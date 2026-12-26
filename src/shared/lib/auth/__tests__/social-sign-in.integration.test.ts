import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";
import { hashPassword } from "better-auth/crypto";
import { decryptOAuthToken } from "better-auth/oauth2";
import type { AuthContext } from "better-auth";
import type { DomainEvent } from "@/shared/lib/events";

const { envOverrides, stubProfile, received } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
  stubProfile: {
    id: "stub-account-1",
    email: "new@example.com",
    name: "Nowy",
    emailVerified: true,
  },
  received: [] as DomainEvent[],
}));

vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  const { stubSocialProvider } =
    await import("@/test/integration/stub-social-provider");
  const record = (event: DomainEvent) => {
    received.push(event);
  };
  return {
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    gatoConfig: {},
    moduleEvents: [],
    moduleCommandHooks: [],
    env: new Proxy(
      {},
      {
        get: (_target, key) =>
          typeof key === "string" && key in envOverrides
            ? envOverrides[key]
            : Reflect.get(realEnv, key),
      },
    ),
    authPlugins: [stubSocialProvider({ id: "stub", profile: stubProfile })],
    auditSinks: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "users.impersonation-stopped": {
            id: "probe.impersonation-stopped",
            run: record,
          },
        },
      },
    ],
  };
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { createInvitationLinkValue } from "@/shared/lib/auth/invitation-link";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "password-123456";
const INV_A = "11111111-1111-4111-8111-111111111111";
const INV_B = "22222222-2222-4222-8222-222222222222";
const INV_OTHER = "33333333-3333-4333-8333-333333333333";
const IN_A_WEEK = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

let world: { ownerId: string; orgA: string; orgB: string };

function cookiesOf(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .filter((entry) => entry !== "");
}

function post(
  path: string,
  body: unknown,
  cookies: readonly string[] = [],
): Promise<Response> {
  const headers = new Headers({
    origin: ORIGIN,
    "content-type": "application/json",
  });
  if (cookies.length > 0) {
    headers.set("cookie", cookies.join("; "));
  }
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
  );
}

interface SocialFlow {
  start: Response;
  callback: Response | null;
}

async function socialFlow(input: {
  start: string;
  body: Record<string, unknown>;
  startCookies?: readonly string[];
  callbackCookies?: readonly string[];
}): Promise<SocialFlow> {
  const start = await post(
    input.start,
    {
      provider: "stub",
      callbackURL: "/dashboard",
      disableRedirect: true,
      ...input.body,
    },
    input.startCookies ?? [],
  );
  const body = (await start.clone().json()) as { url?: string };
  if (!body.url) {
    return { start, callback: null };
  }
  const state = new URL(body.url).searchParams.get("state") ?? "";
  const cookies = [
    ...(input.callbackCookies ?? input.startCookies ?? []),
    ...cookiesOf(start),
  ];
  const callback = await auth.handler(
    new Request(
      `${ORIGIN}/api/auth/callback/stub?code=stub-code&state=${encodeURIComponent(state)}`,
      { method: "GET", headers: { cookie: cookies.join("; ") } },
    ),
  );
  return { start, callback };
}

function signInWithStub(body: Record<string, unknown> = {}) {
  return socialFlow({ start: "/sign-in/social", body });
}

function errorOf(callback: Response | null): string | null {
  const location = callback?.headers.get("location") ?? "";
  return new URL(location, ORIGIN).searchParams.get("error");
}

async function sessionCookieFor(token: string): Promise<string> {
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return signed.split(";")[0] ?? "";
}

async function ownSessionCookie(userId: string): Promise<string> {
  const session = await createSession({
    userId,
    activeOrganizationId: world.orgA,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  return sessionCookieFor(token);
}

async function localUser(input: {
  email: string;
  emailVerified: boolean;
  role?: "user" | "admin" | "superadmin";
  withPassword?: boolean;
  banned?: boolean;
}): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: input.email,
      name: input.email.split("@")[0] ?? input.email,
      emailVerified: input.emailVerified,
      role: input.role ?? "user",
      banned: input.banned ?? false,
    },
    select: { id: true },
  });
  if (input.withPassword ?? true) {
    await prisma.account.create({
      data: {
        userId: user.id,
        providerId: "credential",
        accountId: user.id,
        password: await hashPassword(PASSWORD),
      },
    });
  }
  return user.id;
}

async function linkStubAccount(userId: string): Promise<void> {
  await prisma.account.create({
    data: { userId, providerId: "stub", accountId: "stub-account-1" },
  });
}

async function stubAccounts() {
  return prisma.account.findMany({
    where: { providerId: "stub" },
    select: { userId: true, accountId: true },
  });
}

async function sessionsOf(userId: string): Promise<number> {
  return prisma.session.count({ where: { userId } });
}

async function invite(input: {
  id: string;
  organizationId: string;
  email: string;
  role?: "member" | "admin";
  createdAt?: Date;
}): Promise<void> {
  await prisma.invitation.create({
    data: {
      id: input.id,
      organizationId: input.organizationId,
      inviterId: world.ownerId,
      email: input.email,
      role: input.role ?? "member",
      status: "pending",
      expiresAt: IN_A_WEEK(),
      createdAt: input.createdAt ?? new Date("2026-12-10T00:00:00.000Z"),
    },
  });
}

async function membershipsOf(email: string) {
  return prisma.member.findMany({
    where: { user: { email } },
    select: { organizationId: true, role: true },
  });
}

async function statusOf(invitationId: string): Promise<string> {
  const invitation = await prisma.invitation.findUniqueOrThrow({
    where: { id: invitationId },
    select: { status: true },
  });
  return invitation.status;
}

beforeEach(async () => {
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
  envOverrides.AUTH_PUBLIC_SIGNUP = false;
  envOverrides.MULTI_ORG = false;
  Object.assign(stubProfile, {
    id: "stub-account-1",
    email: "new@example.com",
    name: "Nowy",
    emailVerified: true,
  });
  received.length = 0;
  mailCapture.clear();
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.com", role: "admin" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  world = { ownerId: owner.id, orgA: orgA.id, orgB: orgB.id };
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("implicit account linking", () => {
  it("an unverified local account with a password is not linked to a verified provider identity", async () => {
    const userId = await localUser({
      email: "u@example.com",
      emailVerified: false,
    });
    stubProfile.email = "u@example.com";

    const { callback } = await signInWithStub();

    expect(callback?.status).toBe(302);
    expect(errorOf(callback)).toBe("account_not_linked");
    expect(await stubAccounts()).toEqual([]);
    expect(await sessionsOf(userId)).toBe(0);
    expect(await prisma.user.count({ where: { email: "u@example.com" } })).toBe(
      1,
    );
  });

  it("a verified local account gets the provider account on the same user and no new user", async () => {
    const userId = await localUser({
      email: "u@example.com",
      emailVerified: true,
    });
    stubProfile.email = "u@example.com";

    const { callback } = await signInWithStub();

    expect(callback?.headers.get("location")).toBe("/dashboard");
    expect(await stubAccounts()).toEqual([
      { userId, accountId: "stub-account-1" },
    ]);
    expect(await prisma.user.count({ where: { email: "u@example.com" } })).toBe(
      1,
    );
    expect(await sessionsOf(userId)).toBe(1);
  });

  it("a provider that reports an unverified email is not linked to a verified local account", async () => {
    const userId = await localUser({
      email: "u@example.com",
      emailVerified: true,
    });
    Object.assign(stubProfile, {
      email: "u@example.com",
      emailVerified: false,
    });

    const { callback } = await signInWithStub();

    expect(errorOf(callback)).toBe("account_not_linked");
    expect(await stubAccounts()).toEqual([]);
    expect(await sessionsOf(userId)).toBe(0);
  });

  it("the production instance trusts no provider", async () => {
    const context = await auth.$context;

    expect(context.trustedProviders).toEqual([]);
  });
});

describe("explicit account linking", () => {
  it("a signed-in user cannot link an identity with another email address", async () => {
    const userId = await localUser({
      email: "u@example.com",
      emailVerified: true,
    });
    stubProfile.email = "other@example.com";
    const cookie = await ownSessionCookie(userId);

    const { callback } = await socialFlow({
      start: "/link-social",
      body: { callbackURL: "/account" },
      startCookies: [cookie],
    });

    expect(callback?.status).toBe(302);
    expect(errorOf(callback)).toBe("email_does_not_match");
    expect(await stubAccounts()).toEqual([]);
  });

  it("a signed-in user links an identity with the same verified email", async () => {
    const userId = await localUser({
      email: "u@example.com",
      emailVerified: true,
    });
    stubProfile.email = "u@example.com";
    const cookie = await ownSessionCookie(userId);

    const { callback } = await socialFlow({
      start: "/link-social",
      body: { callbackURL: "/account" },
      startCookies: [cookie],
    });

    expect(callback?.headers.get("location")).toBe("/account");
    expect(await stubAccounts()).toEqual([
      { userId, accountId: "stub-account-1" },
    ]);
  });
});

describe("provider tokens at rest", () => {
  it("stores the access token encrypted and decryptable with the better-auth helper", async () => {
    await localUser({ email: "u@example.com", emailVerified: true });
    stubProfile.email = "u@example.com";

    await signInWithStub();

    const account = await prisma.account.findFirstOrThrow({
      where: { providerId: "stub" },
      select: { accessToken: true },
    });
    expect(account.accessToken).not.toBeNull();
    expect(account.accessToken).not.toBe("stub-access-token");
    expect(
      await decryptOAuthToken(
        account.accessToken ?? "",
        (await auth.$context) as unknown as AuthContext,
      ),
    ).toBe("stub-access-token");
  });
});

describe("invitation hint on invite-only social sign-up", () => {
  it("a verified address invited to ORG_A with its invitation id in additionalData joins ORG_A", async () => {
    await invite({
      id: INV_A,
      organizationId: world.orgA,
      email: "new@example.com",
    });

    const { callback } = await signInWithStub({
      additionalData: { invitationId: INV_A },
    });

    expect(callback?.headers.get("location")).toBe("/dashboard");
    expect(
      await prisma.user.count({ where: { email: "new@example.com" } }),
    ).toBe(1);
    expect(await membershipsOf("new@example.com")).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
    expect(await statusOf(INV_A)).toBe("accepted");
  });

  it("an unverified provider email with its own link value in additionalData is refused with email_not_verified", async () => {
    stubProfile.emailVerified = false;
    await invite({
      id: INV_A,
      organizationId: world.orgA,
      email: "new@example.com",
    });

    const { callback } = await signInWithStub({
      additionalData: {
        invitationId: createInvitationLinkValue({
          id: INV_A,
          email: "new@example.com",
        }),
      },
    });

    expect(errorOf(callback)).toBe("email_not_verified");
    expect(
      await prisma.user.count({ where: { email: "new@example.com" } }),
    ).toBe(0);
    expect(await membershipsOf("new@example.com")).toEqual([]);
    expect(await statusOf(INV_A)).toBe("pending");
  });

  it("an invite-only social sign-up needs a verified address or the link value of its invitation", async () => {
    stubProfile.emailVerified = false;
    await invite({
      id: INV_A,
      organizationId: world.orgA,
      email: "new@example.com",
    });

    const { callback } = await signInWithStub({
      additionalData: { invitationId: INV_A },
    });

    expect(errorOf(callback)).toBe("SIGNUP_DISABLED");
    expect(
      await prisma.user.count({ where: { email: "new@example.com" } }),
    ).toBe(0);
    expect(await statusOf(INV_A)).toBe("pending");
  });

  it.each([
    [
      "the link value",
      () => createInvitationLinkValue({ id: INV_B, email: "new@example.com" }),
    ],
    [
      "the id with another proof",
      () =>
        INV_B +
        createInvitationLinkValue({
          id: INV_A,
          email: "new@example.com",
        }).slice(36),
    ],
  ])(
    "a verified address with %s of the newer invitation joins that one",
    async (_label, invitationId) => {
      await invite({
        id: INV_A,
        organizationId: world.orgA,
        email: "new@example.com",
        createdAt: new Date("2026-12-10T00:00:00.000Z"),
      });
      await invite({
        id: INV_B,
        organizationId: world.orgB,
        email: "new@example.com",
        role: "admin",
        createdAt: new Date("2026-12-12T00:00:00.000Z"),
      });

      await signInWithStub({
        additionalData: { invitationId: invitationId() },
      });

      expect(await membershipsOf("new@example.com")).toEqual([
        { organizationId: world.orgB, role: "admin" },
      ]);
      expect(await statusOf(INV_A)).toBe("pending");
    },
  );

  it("the invitation id from additionalData picks the newer of two invitations for the email", async () => {
    await invite({
      id: INV_A,
      organizationId: world.orgA,
      email: "new@example.com",
      role: "member",
      createdAt: new Date("2026-12-10T00:00:00.000Z"),
    });
    await invite({
      id: INV_B,
      organizationId: world.orgB,
      email: "new@example.com",
      role: "admin",
      createdAt: new Date("2026-12-12T00:00:00.000Z"),
    });

    await signInWithStub({ additionalData: { invitationId: INV_B } });

    expect(await membershipsOf("new@example.com")).toEqual([
      { organizationId: world.orgB, role: "admin" },
    ]);
    expect(await statusOf(INV_B)).toBe("accepted");
    expect(await statusOf(INV_A)).toBe("pending");
  });

  it("a serverContext forged inside additionalData is ignored and the oldest invitation wins", async () => {
    await invite({
      id: INV_A,
      organizationId: world.orgA,
      email: "new@example.com",
      role: "member",
      createdAt: new Date("2026-12-10T00:00:00.000Z"),
    });
    await invite({
      id: INV_B,
      organizationId: world.orgB,
      email: "new@example.com",
      role: "admin",
      createdAt: new Date("2026-12-12T00:00:00.000Z"),
    });

    await signInWithStub({
      additionalData: { serverContext: { invitationId: INV_B } },
    });

    expect(await membershipsOf("new@example.com")).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
    expect(await statusOf(INV_B)).toBe("pending");
  });

  it("another address's invitation id gives the same refusal as an uninvited address, and no user", async () => {
    await invite({
      id: INV_OTHER,
      organizationId: world.orgA,
      email: "other@example.com",
    });

    const withForeignHint = await signInWithStub({
      additionalData: { invitationId: INV_OTHER },
    });
    const withoutHint = await signInWithStub();

    expect(errorOf(withForeignHint.callback)).toBe("SIGNUP_DISABLED");
    expect(errorOf(withoutHint.callback)).toBe("SIGNUP_DISABLED");
    expect(
      await prisma.user.count({ where: { email: "new@example.com" } }),
    ).toBe(0);
    expect(await statusOf(INV_OTHER)).toBe("pending");
  });
});

describe("invitation page as the callback URL of an invite-only social sign-up", () => {
  async function inviteToBothOrganizations(): Promise<void> {
    await invite({
      id: INV_A,
      organizationId: world.orgA,
      email: "new@example.com",
      role: "member",
      createdAt: new Date("2026-12-10T00:00:00.000Z"),
    });
    await invite({
      id: INV_B,
      organizationId: world.orgB,
      email: "new@example.com",
      role: "admin",
      createdAt: new Date("2026-12-12T00:00:00.000Z"),
    });
  }

  it.each([
    [
      "the link value",
      () =>
        `/accept-invitation/${createInvitationLinkValue({ id: INV_B, email: "new@example.com" })}`,
    ],
    ["a bare id under a locale", () => `/en/accept-invitation/${INV_B}`],
  ])(
    "a verified address with %s of the newer invitation joins only that organization",
    async (_label, callbackURL) => {
      await inviteToBothOrganizations();

      await signInWithStub({ callbackURL: callbackURL() });

      expect(await membershipsOf("new@example.com")).toEqual([
        { organizationId: world.orgB, role: "admin" },
      ]);
      expect(await statusOf(INV_B)).toBe("accepted");
      expect(await statusOf(INV_A)).toBe("pending");
    },
  );

  it("an unverified provider email with its own link value is refused with email_not_verified", async () => {
    stubProfile.emailVerified = false;
    await invite({
      id: INV_A,
      organizationId: world.orgA,
      email: "new@example.com",
    });

    const { callback } = await signInWithStub({
      callbackURL: `/accept-invitation/${createInvitationLinkValue({ id: INV_A, email: "new@example.com" })}`,
    });

    expect(errorOf(callback)).toBe("email_not_verified");
    expect(
      await prisma.user.count({ where: { email: "new@example.com" } }),
    ).toBe(0);
    expect(await membershipsOf("new@example.com")).toEqual([]);
    expect(await statusOf(INV_A)).toBe("pending");
  });

  it("another address's invitation is not used and the own invitation wins", async () => {
    await invite({
      id: INV_A,
      organizationId: world.orgA,
      email: "new@example.com",
    });
    await invite({
      id: INV_OTHER,
      organizationId: world.orgB,
      email: "other@example.com",
      role: "admin",
    });

    await signInWithStub({
      callbackURL: `/accept-invitation/${createInvitationLinkValue({ id: INV_OTHER, email: "other@example.com" })}`,
    });

    expect(await membershipsOf("new@example.com")).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
    expect(await statusOf(INV_A)).toBe("accepted");
    expect(await statusOf(INV_OTHER)).toBe("pending");
  });

  it("another address's invitation does not let an uninvited address in", async () => {
    await invite({
      id: INV_OTHER,
      organizationId: world.orgB,
      email: "other@example.com",
    });

    const { callback } = await signInWithStub({
      callbackURL: `/accept-invitation/${createInvitationLinkValue({ id: INV_OTHER, email: "other@example.com" })}`,
    });

    expect(errorOf(callback)).toBe("SIGNUP_DISABLED");
    expect(
      await prisma.user.count({ where: { email: "new@example.com" } }),
    ).toBe(0);
    expect(await statusOf(INV_OTHER)).toBe("pending");
  });

  it("a person who already has an account signs in without joining, and the invitation stays pending", async () => {
    const userId = await localUser({
      email: "new@example.com",
      emailVerified: true,
    });
    await linkStubAccount(userId);
    await prisma.member.create({
      data: { userId, organizationId: world.orgB, role: "member" },
    });
    await invite({
      id: INV_A,
      organizationId: world.orgA,
      email: "new@example.com",
      role: "admin",
    });

    const { callback } = await signInWithStub({
      callbackURL: `/accept-invitation/${createInvitationLinkValue({ id: INV_A, email: "new@example.com" })}`,
    });

    expect(errorOf(callback)).toBeNull();
    expect(await sessionsOf(userId)).toBe(1);
    expect(await membershipsOf("new@example.com")).toEqual([
      { organizationId: world.orgB, role: "member" },
    ]);
    expect(await statusOf(INV_A)).toBe("pending");
  });
});

describe("the ID token form of /sign-in/social", () => {
  it.each([false, true])(
    "is refused with 400 SOCIAL_ID_TOKEN_NOT_SUPPORTED, no user and no session (AUTH_PUBLIC_SIGNUP=%s)",
    async (publicSignup) => {
      envOverrides.AUTH_PUBLIC_SIGNUP = publicSignup;
      await invite({
        id: INV_A,
        organizationId: world.orgA,
        email: "new@example.com",
      });
      const sessionsBefore = await prisma.session.count();

      const response = await post("/sign-in/social", {
        provider: "stub",
        idToken: { token: "x" },
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: "SOCIAL_ID_TOKEN_NOT_SUPPORTED",
        message: "Sign-in with an ID token is not supported",
      });
      expect(
        await prisma.user.count({ where: { email: "new@example.com" } }),
      ).toBe(0);
      expect(await prisma.session.count()).toBe(sessionsBefore);
      expect(await statusOf(INV_A)).toBe("pending");
    },
  );

  it("is refused for an existing user with a linked account, without a session", async () => {
    const userId = await localUser({
      email: "new@example.com",
      emailVerified: true,
    });
    await linkStubAccount(userId);

    const response = await post("/sign-in/social", {
      provider: "stub",
      idToken: { token: "x" },
    });

    expect(response.status).toBe(400);
    expect(await sessionsOf(userId)).toBe(0);
  });
});

describe("superadmin accounts and social sign-in (default switch)", () => {
  it("a superadmin with a linked account completing the callback gets no session", async () => {
    const userId = await localUser({
      email: "serwis@example.com",
      emailVerified: true,
      role: "superadmin",
    });
    await linkStubAccount(userId);
    stubProfile.email = "serwis@example.com";

    const { callback } = await signInWithStub();

    expect(callback?.status).toBe(302);
    expect(errorOf(callback)).toBe("SOCIAL_SIGN_IN_NOT_ALLOWED");
    expect(await sessionsOf(userId)).toBe(0);
  });

  it("a verified superadmin without a linked account is neither linked nor signed in", async () => {
    const userId = await localUser({
      email: "serwis@example.com",
      emailVerified: true,
      role: "superadmin",
    });
    stubProfile.email = "serwis@example.com";

    const { callback } = await signInWithStub();

    expect(errorOf(callback)).toBe("SOCIAL_SIGN_IN_NOT_ALLOWED");
    expect(await stubAccounts()).toEqual([]);
    expect(await sessionsOf(userId)).toBe(0);
  });

  it("the same superadmin signing in with the password gets a session", async () => {
    const userId = await localUser({
      email: "serwis@example.com",
      emailVerified: true,
      role: "superadmin",
    });
    await linkStubAccount(userId);

    const response = await post("/sign-in/email", {
      email: "serwis@example.com",
      password: PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(await sessionsOf(userId)).toBe(1);
  });

  it.each(["admin", "user"] as const)(
    "a %s with a linked account completing the callback gets a session",
    async (role) => {
      const userId = await localUser({
        email: "staff@example.com",
        emailVerified: true,
        role,
      });
      await linkStubAccount(userId);
      stubProfile.email = "staff@example.com";

      const { callback } = await signInWithStub();

      expect(callback?.headers.get("location")).toBe("/dashboard");
      expect(await sessionsOf(userId)).toBe(1);
    },
  );

  it("a superadmin calling linkSocial is refused and no account row is added", async () => {
    const userId = await localUser({
      email: "serwis@example.com",
      emailVerified: true,
      role: "superadmin",
    });
    stubProfile.email = "serwis@example.com";
    const cookie = await ownSessionCookie(userId);

    const { callback } = await socialFlow({
      start: "/link-social",
      body: { callbackURL: "/account" },
      startCookies: [cookie],
    });

    expect(callback?.status).toBe(302);
    expect(errorOf(callback)).toBe("SOCIAL_SIGN_IN_NOT_ALLOWED");
    expect(await stubAccounts()).toEqual([]);
  });

  it("an admin calling linkSocial gets the account row", async () => {
    const userId = await localUser({
      email: "staff@example.com",
      emailVerified: true,
      role: "admin",
    });
    stubProfile.email = "staff@example.com";
    const cookie = await ownSessionCookie(userId);

    await socialFlow({
      start: "/link-social",
      body: { callbackURL: "/account" },
      startCookies: [cookie],
    });

    expect(await stubAccounts()).toEqual([
      { userId, accountId: "stub-account-1" },
    ]);
  });
});

describe("social sign-in during an impersonation", () => {
  async function impersonation() {
    const targetId = await localUser({
      email: "target@example.com",
      emailVerified: true,
    });
    const actorId = await localUser({
      email: "serwis@example.com",
      emailVerified: true,
      role: "superadmin",
    });
    const token = "token-impersonation-social";
    const session = await prisma.session.create({
      data: {
        userId: targetId,
        token,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        activeOrganizationId: world.orgA,
        impersonatedBy: actorId,
      },
      select: { id: true },
    });
    return {
      targetId,
      actorId,
      sessionId: session.id,
      cookie: await sessionCookieFor(token),
    };
  }

  it("starting a social sign-in in the impersonation session is refused with 403 IMPERSONATION_BLOCKED", async () => {
    const { cookie } = await impersonation();

    const response = await post(
      "/sign-in/social",
      { provider: "stub", callbackURL: "/dashboard", disableRedirect: true },
      [cookie],
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "IMPERSONATION_BLOCKED",
      message: "This action is not available while you act as another user",
    });
  });

  it("a callback started in another context and finished with the impersonation cookie redirects to sign-in and keeps the impersonation", async () => {
    const userId = await localUser({
      email: "new@example.com",
      emailVerified: true,
    });
    await linkStubAccount(userId);
    const { cookie, sessionId, actorId } = await impersonation();
    const sessionsBefore = await prisma.session.count();

    const { callback } = await socialFlow({
      start: "/sign-in/social",
      body: {},
      startCookies: [],
      callbackCookies: [cookie],
    });

    expect(callback?.status).toBe(302);
    expect(callback?.headers.get("location")).toBe(
      "http://localhost:3000/sign-in?error=IMPERSONATION_BLOCKED&provider=stub",
    );
    expect(await prisma.session.count()).toBe(sessionsBefore);
    expect(await sessionsOf(userId)).toBe(0);
    expect(
      await prisma.session.findUnique({
        where: { id: sessionId },
        select: { impersonatedBy: true },
      }),
    ).toEqual({ impersonatedBy: actorId });
    expect(
      received.filter((event) => event.name === "users.impersonation-stopped"),
    ).toEqual([]);
  });

  it("the same callback without the impersonation cookie signs the user in", async () => {
    const userId = await localUser({
      email: "new@example.com",
      emailVerified: true,
    });
    await linkStubAccount(userId);

    const { callback } = await signInWithStub();

    expect(callback?.headers.get("location")).toBe("/dashboard");
    expect(await sessionsOf(userId)).toBe(1);
  });
});

describe("suspended users", () => {
  it("a banned user with a linked account completing the callback gets no session", async () => {
    const userId = await localUser({
      email: "new@example.com",
      emailVerified: true,
      banned: true,
    });
    await linkStubAccount(userId);

    const { callback } = await signInWithStub();

    expect(callback?.status).toBe(302);
    expect(errorOf(callback)).toBe("BANNED_USER");
    expect(await sessionsOf(userId)).toBe(0);
  });
});

describe("callback URL origin check", () => {
  it.each([
    "//evil.example",
    "/\\evil.example",
    "https://evil.example",
    "%2F%2Fevil.example",
  ])("/sign-in/social with callbackURL %s → 403", async (callbackURL) => {
    const response = await post("/sign-in/social", {
      provider: "stub",
      callbackURL,
      disableRedirect: true,
    });

    expect(response.status).toBe(403);
  });

  it("/sign-in/social with callbackURL /dashboard → 200 with the provider URL", async () => {
    const response = await post("/sign-in/social", {
      provider: "stub",
      callbackURL: "/dashboard",
      disableRedirect: true,
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { url?: string };
    expect(new URL(body.url ?? "").host).toBe("stub-provider.invalid");
  });
});

describe("the ID token form of /link-social", () => {
  it("is refused with 400 SOCIAL_ID_TOKEN_NOT_SUPPORTED and no account row is added", async () => {
    const userId = await localUser({
      email: "u@example.com",
      emailVerified: true,
    });
    stubProfile.email = "u@example.com";
    const cookie = await ownSessionCookie(userId);

    const response = await post(
      "/link-social",
      { provider: "stub", idToken: { token: "x" }, callbackURL: "/account" },
      [cookie],
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SOCIAL_ID_TOKEN_NOT_SUPPORTED",
      message: "Sign-in with an ID token is not supported",
    });
    expect(await stubAccounts()).toEqual([]);
  });
});

describe("provider account info during an impersonation", () => {
  async function linkedTarget(): Promise<{
    userId: string;
    accountId: string;
  }> {
    const userId = await localUser({
      email: "new@example.com",
      emailVerified: true,
    });
    await signInWithStub();
    const account = await prisma.account.findFirstOrThrow({
      where: { userId, providerId: "stub" },
      select: { id: true },
    });
    return { userId, accountId: account.id };
  }

  function accountInfo(accountId: string, cookie: string): Promise<Response> {
    return auth.handler(
      new Request(
        `${ORIGIN}/api/auth/account-info?accountId=${encodeURIComponent(accountId)}`,
        { method: "GET", headers: { origin: ORIGIN, cookie } },
      ),
    );
  }

  it("GET /account-info in the impersonation session is refused with 403 IMPERSONATION_BLOCKED", async () => {
    const { userId, accountId } = await linkedTarget();
    const actorId = await localUser({
      email: "serwis@example.com",
      emailVerified: true,
      role: "superadmin",
    });
    await prisma.session.create({
      data: {
        userId,
        token: "token-impersonation-account-info",
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        activeOrganizationId: world.orgA,
        impersonatedBy: actorId,
      },
    });

    const response = await accountInfo(
      accountId,
      await sessionCookieFor("token-impersonation-account-info"),
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "IMPERSONATION_BLOCKED",
      message: "This action is not available while you act as another user",
    });
  });

  it("GET /account-info in the user's own session returns the provider profile", async () => {
    const { userId, accountId } = await linkedTarget();

    const response = await accountInfo(
      accountId,
      await ownSessionCookie(userId),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      user: { email: "new@example.com" },
      account: { id: accountId, providerId: "stub" },
    });
  });
});
