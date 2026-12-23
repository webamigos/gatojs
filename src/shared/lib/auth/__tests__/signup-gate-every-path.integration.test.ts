import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DomainEvent } from "@/shared/lib/events";

const { envOverrides, stubProfile, serverHint, received } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
  stubProfile: {
    id: "stub-account-1",
    email: "new@example.com",
    name: "Nowy",
    emailVerified: true,
  },
  serverHint: { invitationId: null as string | null },
  received: [] as DomainEvent[],
}));

vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  const { stubSocialProvider } =
    await import("@/test/integration/stub-social-provider");
  const { addOAuthServerContext, createAuthEndpoint, createAuthMiddleware } =
    await import("better-auth/api");
  const record = (event: DomainEvent) => {
    received.push(event);
  };
  const creatingPlugin = {
    id: "test-creating-plugin",
    endpoints: {
      testCreateUser: createAuthEndpoint(
        "/test/create-user",
        { method: "POST" },
        async (ctx) => {
          const user = await ctx.context.internalAdapter.createUser(
            { email: "new@example.com", name: "Plugin", emailVerified: true },
            { method: "test-plugin" },
          );
          return ctx.json({ id: user?.id ?? null });
        },
      ),
    },
    hooks: {
      before: [
        {
          matcher: (context: { path?: string }) =>
            context.path === "/sign-in/social",
          handler: createAuthMiddleware(async () => {
            if (serverHint.invitationId !== null) {
              await addOAuthServerContext({
                invitationId: serverHint.invitationId,
              });
            }
          }),
        },
      ],
    },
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
    authPlugins: [
      stubSocialProvider({ id: "stub", profile: stubProfile }),
      creatingPlugin,
    ],
    auditSinks: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "auth.signed-up": { id: "probe.signed-up", run: record },
          "users.invitation-accepted": {
            id: "probe.invitation-accepted",
            run: record,
          },
          "organizations.member-added": {
            id: "probe.member-added",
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
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { signInThroughStub } from "@/test/integration/stub-social-provider";

const ORIGIN = "http://localhost:3000";
const INV_A = "11111111-1111-4111-8111-111111111111";
const INV_B = "22222222-2222-4222-8222-222222222222";
const INV_OTHER = "33333333-3333-4333-8333-333333333333";
const IN_A_WEEK = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

let world: { inviterId: string; orgA: string; orgB: string };

async function invite(input: {
  id: string;
  organizationId: string;
  email: string;
  role?: "member" | "admin";
  status?: "pending" | "accepted" | "canceled";
  expiresAt?: Date;
  createdAt?: Date;
}): Promise<void> {
  await prisma.invitation.create({
    data: {
      id: input.id,
      organizationId: input.organizationId,
      inviterId: world.inviterId,
      email: input.email,
      role: input.role ?? "member",
      status: input.status ?? "pending",
      expiresAt: input.expiresAt ?? IN_A_WEEK(),
      createdAt: input.createdAt ?? new Date("2026-12-10T00:00:00.000Z"),
    },
  });
}

function postJson(path: string, body: unknown): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function signUpEmail(body: Record<string, unknown>): Promise<Response> {
  return postJson("/sign-up/email", {
    name: "Nowy",
    password: "password-123456",
    ...body,
  });
}

async function usersWithEmail(email: string): Promise<number> {
  return prisma.user.count({ where: { email } });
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

function signedUpEvents() {
  return received
    .filter((event) => event.name === "auth.signed-up")
    .map((event) => ({
      organizationId: event.organizationId,
      email: (event.payload as { email: string }).email,
    }));
}

function errorCodeOf(callback: Response | null): string | null {
  const location = callback?.headers.get("location") ?? "";
  return new URL(location, ORIGIN).searchParams.get("error");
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
  serverHint.invitationId = null;
  received.length = 0;
  await resetDatabase();
  const inviter = await createUser({
    email: "owner@example.com",
    role: "admin",
  });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: inviter.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: inviter.id, role: "owner" }],
  });
  world = { inviterId: inviter.id, orgA: orgA.id, orgB: orgB.id };
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("invite-only /sign-up/email on a real database", () => {
  it("an uninvited address without an invitation id → 403 SIGNUP_DISABLED and no user row", async () => {
    const response = await signUpEmail({ email: "new@example.com" });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "SIGNUP_DISABLED",
      message: "Sign-up is disabled",
    });
    expect(await usersWithEmail("new@example.com")).toBe(0);
  });

  it("an uninvited address with another email's invitation id → 403 INVITATION_INVALID and no user row", async () => {
    await invite({
      id: INV_OTHER,
      organizationId: world.orgA,
      email: "other@example.com",
    });

    const response = await signUpEmail({
      email: "new@example.com",
      invitationId: INV_OTHER,
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "INVITATION_INVALID",
      message: "The invitation is invalid or has expired",
    });
    expect(await usersWithEmail("new@example.com")).toBe(0);
    expect(await statusOf(INV_OTHER)).toBe("pending");
  });

  it("an address invited to ORG_A → one user, one member row in ORG_A, none in ORG_B, invitation accepted, one auth.signed-up", async () => {
    await invite({
      id: INV_A,
      organizationId: world.orgA,
      email: "new@example.com",
    });

    const response = await signUpEmail({
      email: "new@example.com",
      invitationId: createInvitationLinkValue({
        id: INV_A,
        email: "new@example.com",
      }),
    });

    expect(response.status).toBe(200);
    expect(await usersWithEmail("new@example.com")).toBe(1);
    expect(await membershipsOf("new@example.com")).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
    expect(await statusOf(INV_A)).toBe("accepted");
    expect(signedUpEvents()).toEqual([
      { organizationId: world.orgA, email: "new@example.com" },
    ]);
  });
});

describe("invite-only /callback/stub on a real database", () => {
  it("an uninvited verified address → redirected with SIGNUP_DISABLED, no user and no account row", async () => {
    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(callback?.status).toBe(302);
    expect(errorCodeOf(callback)).toBe("SIGNUP_DISABLED");
    expect(await usersWithEmail("new@example.com")).toBe(0);
    expect(await prisma.account.count({ where: { providerId: "stub" } })).toBe(
      0,
    );
    expect(signedUpEvents()).toEqual([]);
  });

  it("a verified address invited to ORG_A → one user, one member row in ORG_A, none in ORG_B, invitation accepted, one auth.signed-up", async () => {
    await invite({
      id: INV_A,
      organizationId: world.orgA,
      email: "new@example.com",
    });

    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(callback?.status).toBe(302);
    expect(callback?.headers.get("location")).toBe("/dashboard");
    expect(await usersWithEmail("new@example.com")).toBe(1);
    expect(await membershipsOf("new@example.com")).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
    expect(await statusOf(INV_A)).toBe("accepted");
    expect(signedUpEvents()).toEqual([
      { organizationId: world.orgA, email: "new@example.com" },
    ]);
  });

  it("an invitation addressed in another letter case still lets the verified provider email in", async () => {
    await invite({
      id: INV_A,
      organizationId: world.orgA,
      email: "New@Example.com",
    });

    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(callback?.headers.get("location")).toBe("/dashboard");
    expect(await membershipsOf("new@example.com")).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
  });

  it.each([
    ["accepted", { status: "accepted" as const }],
    ["canceled", { status: "canceled" as const }],
    ["expired", { expiresAt: new Date("2026-01-01T00:00:00.000Z") }],
  ])(
    "an address whose only invitation is %s → redirected with SIGNUP_DISABLED and no user row",
    async (_label, invitation) => {
      await invite({
        id: INV_A,
        organizationId: world.orgA,
        email: "new@example.com",
        ...invitation,
      });

      const { callback } = await signInThroughStub(auth.handler, {
        provider: "stub",
      });

      expect(errorCodeOf(callback)).toBe("SIGNUP_DISABLED");
      expect(await usersWithEmail("new@example.com")).toBe(0);
    },
  );

  it("an unverified provider email with a pending invitation but no server hint → redirected with SIGNUP_DISABLED and no user row", async () => {
    stubProfile.emailVerified = false;
    await invite({
      id: INV_A,
      organizationId: world.orgA,
      email: "new@example.com",
    });

    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(errorCodeOf(callback)).toBe("SIGNUP_DISABLED");
    expect(await usersWithEmail("new@example.com")).toBe(0);
    expect(await statusOf(INV_A)).toBe("pending");
  });

  it("an unverified provider email with the link value of its own invitation as server hint is refused with email_not_verified and the invitation stays pending", async () => {
    stubProfile.emailVerified = false;
    await invite({
      id: INV_A,
      organizationId: world.orgA,
      email: "new@example.com",
    });
    serverHint.invitationId = createInvitationLinkValue({
      id: INV_A,
      email: "new@example.com",
    });

    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(errorCodeOf(callback)).toBe("email_not_verified");
    expect(await usersWithEmail("new@example.com")).toBe(0);
    expect(await prisma.account.count({ where: { providerId: "stub" } })).toBe(
      0,
    );
    expect(await membershipsOf("new@example.com")).toEqual([]);
    expect(await statusOf(INV_A)).toBe("pending");
  });

  it("an invite-only social sign-up needs a verified address or the link value → redirected with SIGNUP_DISABLED", async () => {
    stubProfile.emailVerified = false;
    await invite({
      id: INV_A,
      organizationId: world.orgA,
      email: "new@example.com",
    });
    serverHint.invitationId = INV_A;

    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(errorCodeOf(callback)).toBe("SIGNUP_DISABLED");
    expect(await usersWithEmail("new@example.com")).toBe(0);
    expect(await statusOf(INV_A)).toBe("pending");
  });

  it("an unverified provider email with another email's invitation in additionalData → redirected with SIGNUP_DISABLED", async () => {
    stubProfile.emailVerified = false;
    await invite({
      id: INV_OTHER,
      organizationId: world.orgA,
      email: "other@example.com",
    });

    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
      body: { additionalData: { invitationId: INV_OTHER } },
    });

    expect(errorCodeOf(callback)).toBe("SIGNUP_DISABLED");
    expect(await usersWithEmail("new@example.com")).toBe(0);
    expect(await statusOf(INV_OTHER)).toBe("pending");
  });

  it("a verified address with only another email's invitation as server hint → redirected with SIGNUP_DISABLED", async () => {
    await invite({
      id: INV_OTHER,
      organizationId: world.orgA,
      email: "other@example.com",
    });
    serverHint.invitationId = INV_OTHER;

    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(errorCodeOf(callback)).toBe("SIGNUP_DISABLED");
    expect(await usersWithEmail("new@example.com")).toBe(0);
    expect(await statusOf(INV_OTHER)).toBe("pending");
  });
});

describe("invite-only /callback/stub with two pending invitations", () => {
  beforeEach(async () => {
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
  });

  it("without a hint the oldest invitation wins → member of ORG_A only", async () => {
    await signInThroughStub(auth.handler, { provider: "stub" });

    expect(await membershipsOf("new@example.com")).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
    expect(await statusOf(INV_A)).toBe("accepted");
    expect(await statusOf(INV_B)).toBe("pending");
  });

  it("a serverContext forged in client additionalData is not read → member of ORG_A only", async () => {
    await signInThroughStub(auth.handler, {
      provider: "stub",
      body: { additionalData: { serverContext: { invitationId: INV_B } } },
    });

    expect(await membershipsOf("new@example.com")).toEqual([
      { organizationId: world.orgA, role: "member" },
    ]);
    expect(await statusOf(INV_B)).toBe("pending");
  });

  it("an invitationId in the server-side OAuth context picks INV_B → admin of ORG_B only", async () => {
    serverHint.invitationId = INV_B;

    await signInThroughStub(auth.handler, { provider: "stub" });

    expect(await membershipsOf("new@example.com")).toEqual([
      { organizationId: world.orgB, role: "admin" },
    ]);
    expect(await statusOf(INV_B)).toBe("accepted");
    expect(await statusOf(INV_A)).toBe("pending");
    expect(signedUpEvents()).toEqual([
      { organizationId: world.orgB, email: "new@example.com" },
    ]);
  });
});

describe("a plugin endpoint that creates users", () => {
  it.each([false, true])(
    "POST /test/create-user with AUTH_PUBLIC_SIGNUP=%s → 403 SIGNUP_DISABLED and no user row, even for an invited address",
    async (publicSignup) => {
      envOverrides.AUTH_PUBLIC_SIGNUP = publicSignup;
      await invite({
        id: INV_A,
        organizationId: world.orgA,
        email: "new@example.com",
      });

      const response = await postJson("/test/create-user", {});

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        code: "SIGNUP_DISABLED",
        message: "Sign-up is disabled",
      });
      expect(await usersWithEmail("new@example.com")).toBe(0);
      expect(await statusOf(INV_A)).toBe("pending");
    },
  );
});

describe("/sign-in/social with an ID token", () => {
  it.each([
    ["without an invitation", false],
    ["with a pending invitation for the verified email", true],
  ])(
    "invite-only %s → 400 SOCIAL_ID_TOKEN_NOT_SUPPORTED before any user row is written",
    async (_label, invited) => {
      if (invited) {
        await invite({
          id: INV_A,
          organizationId: world.orgA,
          email: "new@example.com",
        });
      }

      const response = await postJson("/sign-in/social", {
        provider: "stub",
        idToken: { token: "stub-id-token" },
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: "SOCIAL_ID_TOKEN_NOT_SUPPORTED",
        message: "Sign-in with an ID token is not supported",
      });
      expect(await usersWithEmail("new@example.com")).toBe(0);
      expect(await membershipsOf("new@example.com")).toEqual([]);
    },
  );
});

describe("admin-created users", () => {
  it("auth.api.createUser called by the server (admin:create) still creates a user without membership or auth.signed-up", async () => {
    await auth.api.createUser({
      body: {
        name: "Admin Two",
        email: "admin2@example.com",
        password: "password-123456",
        role: "admin",
      },
    });

    expect(await usersWithEmail("admin2@example.com")).toBe(1);
    expect(await membershipsOf("admin2@example.com")).toEqual([]);
    expect(signedUpEvents()).toEqual([]);
  });
});
