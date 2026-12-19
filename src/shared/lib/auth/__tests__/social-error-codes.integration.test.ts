import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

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
  const tunedStub = (
    id: string,
    tune: (provider: Record<string, unknown>) => void,
  ): Plugin => {
    const plugin = stubSocialProvider({ id, profile: stubProfile });
    return {
      ...plugin,
      id: `tuned-stub-${id}`,
      init(context: Context) {
        const returned = plugin.init?.(context);
        const provider = context.socialProviders.find(
          (candidate) => candidate.id === id,
        );
        if (provider) {
          tune(provider as unknown as Record<string, unknown>);
        }
        return returned;
      },
    } as Plugin;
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
      tunedStub("stub-closed", (provider) => {
        provider.disableImplicitSignUp = true;
      }),
      tunedStub("stub-verify", (provider) => {
        provider.options = {
          ...(provider.options as Record<string, unknown>),
          requireEmailVerification: true,
        };
      }),
    ],
    auditSinks: [],
    moduleSubscribers: [],
  };
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";
const SIGN_IN_PAGE = "http://localhost:3000/sign-in";

function cookiesOf(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .filter((entry) => entry !== "");
}

async function callbackWithoutErrorURL(
  provider: string,
  extraCookies: readonly string[] = [],
): Promise<Response> {
  const start = await auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({
        provider,
        callbackURL: "/dashboard",
        disableRedirect: true,
      }),
    }),
  );
  const { url } = (await start.json()) as { url?: string };
  const state = new URL(url ?? "").searchParams.get("state") ?? "";
  return auth.handler(
    new Request(
      `${ORIGIN}/api/auth/callback/${provider}?code=stub-code&state=${encodeURIComponent(state)}`,
      {
        method: "GET",
        headers: {
          cookie: [...extraCookies, ...cookiesOf(start)].join("; "),
        },
      },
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

async function localUser(input: {
  email: string;
  emailVerified: boolean;
  role?: "user" | "admin" | "superadmin";
  banned?: boolean;
  linked?: boolean;
}): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: input.email,
      name: "Local",
      emailVerified: input.emailVerified,
      role: input.role ?? "user",
      banned: input.banned ?? false,
    },
    select: { id: true },
  });
  if (input.linked ?? false) {
    await prisma.account.create({
      data: {
        userId: user.id,
        providerId: "stub",
        accountId: "stub-account-1",
      },
    });
  }
  return user.id;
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
  mailCapture.clear();
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.com", role: "admin" });
  await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("the ?error= values a refused callback lands with on the app's sign-in page", () => {
  it("an unverified local account with the same email → account_not_linked", async () => {
    await localUser({ email: "new@example.com", emailVerified: false });

    const response = await callbackWithoutErrorURL("stub");

    expect(response.status).toBe(302);
    expect(landing(response)).toEqual({
      page: SIGN_IN_PAGE,
      error: "account_not_linked",
    });
  });

  it("an uninvited address in an invite-only app → SIGNUP_DISABLED", async () => {
    const response = await callbackWithoutErrorURL("stub");

    expect(landing(response)).toEqual({
      page: SIGN_IN_PAGE,
      error: "SIGNUP_DISABLED",
    });
  });

  it("a provider with implicit sign-up disabled, called without requestSignUp → signup_disabled", async () => {
    envOverrides.AUTH_PUBLIC_SIGNUP = true;

    const response = await callbackWithoutErrorURL("stub-closed");

    expect(landing(response)).toEqual({
      page: SIGN_IN_PAGE,
      error: "signup_disabled",
    });
  });

  it("a provider that shares no email → email_not_found", async () => {
    envOverrides.AUTH_PUBLIC_SIGNUP = true;
    stubProfile.email = "";

    const response = await callbackWithoutErrorURL("stub");

    expect(landing(response)).toEqual({
      page: SIGN_IN_PAGE,
      error: "email_not_found",
    });
  });

  it("a superadmin with a linked account → SOCIAL_SIGN_IN_NOT_ALLOWED", async () => {
    await localUser({
      email: "new@example.com",
      emailVerified: true,
      role: "superadmin",
      linked: true,
    });

    const response = await callbackWithoutErrorURL("stub");

    expect(landing(response)).toEqual({
      page: SIGN_IN_PAGE,
      error: "SOCIAL_SIGN_IN_NOT_ALLOWED",
    });
  });

  it("a suspended user with a linked account → BANNED_USER", async () => {
    await localUser({
      email: "new@example.com",
      emailVerified: true,
      banned: true,
      linked: true,
    });

    const response = await callbackWithoutErrorURL("stub");

    expect(landing(response)).toEqual({
      page: SIGN_IN_PAGE,
      error: "BANNED_USER",
    });
  });

  it("an unverified provider email on a provider that requires verification → email_not_verified", async () => {
    envOverrides.AUTH_PUBLIC_SIGNUP = true;
    stubProfile.emailVerified = false;

    const response = await callbackWithoutErrorURL("stub-verify");

    expect(landing(response)).toEqual({
      page: SIGN_IN_PAGE,
      error: "email_not_verified",
    });
  });

  it("a callback finished in an impersonation session → IMPERSONATION_BLOCKED without a description", async () => {
    const targetId = await localUser({
      email: "target@example.com",
      emailVerified: true,
    });
    const actorId = await localUser({
      email: "serwis@example.com",
      emailVerified: true,
      role: "superadmin",
    });
    await prisma.session.create({
      data: {
        userId: targetId,
        token: "token-impersonation-codes",
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        impersonatedBy: actorId,
      },
    });
    const signed = await serializeSignedCookie(
      "better-auth.session_token",
      "token-impersonation-codes",
      process.env.BETTER_AUTH_SECRET ?? "",
    );

    const response = await callbackWithoutErrorURL("stub", [
      signed.split(";")[0] ?? "",
    ]);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/sign-in?error=IMPERSONATION_BLOCKED&provider=stub",
    );
  });

  it("no refusal lands on the better-auth error page", async () => {
    const response = await callbackWithoutErrorURL("stub");

    expect(response.headers.get("location") ?? "").not.toContain(
      "/api/auth/error",
    );
  });
});
