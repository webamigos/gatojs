import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { envOverrides, stubProfile } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
  stubProfile: {
    id: "stub-account-1",
    email: "new@example.com",
    name: "Nowy",
    emailVerified: true,
  },
}));

vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  const { stubSocialProvider } =
    await import("@/test/integration/stub-social-provider");
  type Plugin = ReturnType<typeof stubSocialProvider>;
  type Context = Parameters<NonNullable<Plugin["init"]>>[0];
  const oidcStub = stubSocialProvider({
    id: "stub-oidc",
    profile: stubProfile,
  });
  const withIdToken: Plugin = {
    ...oidcStub,
    id: "id-token-stub-oidc",
    init(context: Context) {
      const returned = oidcStub.init?.(context);
      const provider = context.socialProviders.find(
        (candidate) => candidate.id === "stub-oidc",
      ) as unknown as Record<string, unknown> | undefined;
      if (provider) {
        provider.validateAuthorizationCode = async () => ({
          accessToken: "stub-access-token",
          idToken: "stub-id-token",
          tokenType: "Bearer",
        });
      }
      return returned;
    },
  } as Plugin;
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
      withIdToken,
    ],
    auditSinks: [],
    moduleSubscribers: [],
  };
});

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";
const SIGN_IN_PAGE = "http://localhost:3000/sign-in";
const INV_A = "11111111-1111-4111-8111-111111111111";
const INV_OTHER = "33333333-3333-4333-8333-333333333333";

let world: { ownerId: string; orgA: string };

function cookiesOf(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .filter((entry) => entry !== "");
}

async function socialSignIn(
  provider: string,
  body: Record<string, unknown> = {},
): Promise<Response> {
  const start = await auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({
        provider,
        callbackURL: "/dashboard",
        disableRedirect: true,
        ...body,
      }),
    }),
  );
  const { url } = (await start.json()) as { url?: string };
  const state = new URL(url ?? "").searchParams.get("state") ?? "";
  return auth.handler(
    new Request(
      `${ORIGIN}/api/auth/callback/${provider}?code=stub-code&state=${encodeURIComponent(state)}`,
      { method: "GET", headers: { cookie: cookiesOf(start).join("; ") } },
    ),
  );
}

function landing(response: Response): { page: string; error: string | null } {
  const location = new URL(response.headers.get("location") ?? "", ORIGIN);
  return {
    page: `${location.origin}${location.pathname}`,
    error: location.searchParams.get("error"),
  };
}

async function invite(input: { id: string; email: string }): Promise<void> {
  await prisma.invitation.create({
    data: {
      id: input.id,
      organizationId: world.orgA,
      inviterId: world.ownerId,
      email: input.email,
      role: "member",
      status: "pending",
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      createdAt: new Date("2026-12-10T00:00:00.000Z"),
    },
  });
}

function usersWithEmail(email: string): Promise<number> {
  return prisma.user.count({ where: { email } });
}

function accountsOfProvider(providerId: string): Promise<number> {
  return prisma.account.count({ where: { providerId } });
}

async function providersOf(email: string): Promise<string[]> {
  const accounts = await prisma.account.findMany({
    where: { user: { email } },
    select: { providerId: true },
    orderBy: { providerId: "asc" },
  });
  return accounts.map((account) => account.providerId);
}

beforeEach(async () => {
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
  envOverrides.AUTH_PUBLIC_SIGNUP = true;
  envOverrides.MULTI_ORG = false;
  Object.assign(stubProfile, {
    id: "stub-account-1",
    email: "new@example.com",
    name: "Nowy",
    emailVerified: true,
  });
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.com", role: "admin" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  world = { ownerId: owner.id, orgA: orgA.id };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("social sign-up with an email the provider has not verified (public sign-up, verification off)", () => {
  it("is refused on the app sign-in page with email_not_verified, and no user, account or session is created", async () => {
    stubProfile.emailVerified = false;
    const sessionsBefore = await prisma.session.count();

    const callback = await socialSignIn("stub");

    expect(callback.status).toBe(302);
    expect(landing(callback)).toEqual({
      page: SIGN_IN_PAGE,
      error: "email_not_verified",
    });
    expect(await usersWithEmail("new@example.com")).toBe(0);
    expect(await accountsOfProvider("stub")).toBe(0);
    expect(await prisma.session.count()).toBe(sessionsBefore);
  });

  it("is refused even when the server-side invitation hint matches the email, and the invitation stays pending", async () => {
    stubProfile.emailVerified = false;
    await invite({ id: INV_A, email: "new@example.com" });

    const callback = await socialSignIn("stub", {
      additionalData: { invitationId: INV_A },
    });

    expect(landing(callback)).toEqual({
      page: SIGN_IN_PAGE,
      error: "email_not_verified",
    });
    expect(await usersWithEmail("new@example.com")).toBe(0);
    expect(await accountsOfProvider("stub")).toBe(0);
    expect(
      await prisma.member.count({
        where: { user: { email: "new@example.com" } },
      }),
    ).toBe(0);
    expect(
      await prisma.invitation.findUniqueOrThrow({
        where: { id: INV_A },
        select: { status: true },
      }),
    ).toEqual({ status: "pending" });
  });

  it("is refused when the invitation hint belongs to another address", async () => {
    stubProfile.emailVerified = false;
    await invite({ id: INV_OTHER, email: "other@example.com" });

    const callback = await socialSignIn("stub", {
      additionalData: { invitationId: INV_OTHER },
    });

    expect(landing(callback)).toEqual({
      page: SIGN_IN_PAGE,
      error: "email_not_verified",
    });
    expect(await usersWithEmail("new@example.com")).toBe(0);
    expect(await accountsOfProvider("stub")).toBe(0);
  });

  it("is refused without an invitation hint even when a pending invitation exists for the address", async () => {
    stubProfile.emailVerified = false;
    await invite({ id: INV_A, email: "new@example.com" });

    const callback = await socialSignIn("stub");

    expect(landing(callback)).toEqual({
      page: SIGN_IN_PAGE,
      error: "email_not_verified",
    });
    expect(await usersWithEmail("new@example.com")).toBe(0);
  });

  it("a returning user signs in even when the provider now reports the email as unverified", async () => {
    await socialSignIn("stub");
    expect(await usersWithEmail("new@example.com")).toBe(1);
    stubProfile.emailVerified = false;

    const callback = await socialSignIn("stub");

    expect(callback.headers.get("location")).toBe("/dashboard");
    expect(await usersWithEmail("new@example.com")).toBe(1);
  });

  it("a provider that verified the email still creates the user and signs it in", async () => {
    const callback = await socialSignIn("stub");

    expect(callback.headers.get("location")).toBe("/dashboard");
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: "new@example.com" },
      select: { id: true, emailVerified: true },
    });
    expect(user.emailVerified).toBe(true);
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(1);
  });
});

describe("pre-registration takeover through an unverified provider email", () => {
  it("an attacker's unverified provider identity cannot claim the address before its owner signs up", async () => {
    stubProfile.email = "victim@example.com";
    stubProfile.emailVerified = false;

    const attack = await socialSignIn("stub");

    expect(landing(attack).error).toBe("email_not_verified");
    expect(await usersWithEmail("victim@example.com")).toBe(0);

    const signUp = await auth.handler(
      new Request(`${ORIGIN}/api/auth/sign-up/email`, {
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({
          email: "victim@example.com",
          password: "password-123456",
          name: "Victim",
        }),
      }),
    );

    expect(signUp.status).toBe(200);
    expect(await usersWithEmail("victim@example.com")).toBe(1);
    expect(await providersOf("victim@example.com")).toEqual(["credential"]);

    const secondAttack = await socialSignIn("stub");

    expect(landing(secondAttack).page).toBe(SIGN_IN_PAGE);
    expect(await providersOf("victim@example.com")).toEqual(["credential"]);
  });
});

describe("ID tokens at rest", () => {
  async function storedTokens() {
    return prisma.account.findFirstOrThrow({
      where: { providerId: "stub-oidc" },
      select: { idToken: true, accessToken: true },
    });
  }

  it("a new user's provider account stores no ID token", async () => {
    const callback = await socialSignIn("stub-oidc");

    expect(callback.headers.get("location")).toBe("/dashboard");
    const account = await storedTokens();
    expect(account.idToken).toBeNull();
    expect(account.accessToken).not.toBeNull();
  });

  it("a returning sign-in keeps the ID token column empty", async () => {
    await socialSignIn("stub-oidc");

    const callback = await socialSignIn("stub-oidc");

    expect(callback.headers.get("location")).toBe("/dashboard");
    expect((await storedTokens()).idToken).toBeNull();
  });

  it("an account linked to a verified local user stores no ID token", async () => {
    await prisma.user.create({
      data: { email: "new@example.com", name: "Local", emailVerified: true },
    });

    const callback = await socialSignIn("stub-oidc");

    expect(callback.headers.get("location")).toBe("/dashboard");
    expect((await storedTokens()).idToken).toBeNull();
  });
});
