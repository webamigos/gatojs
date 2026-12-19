import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { stubProfile } = vi.hoisted(() => ({
  stubProfile: {
    id: "stub-account-1",
    email: "serwis@example.com",
    name: "Serwis",
    emailVerified: true,
  },
}));

vi.mock("@/server-registry.generated", async () => {
  const { stubSocialProvider } =
    await import("@/test/integration/stub-social-provider");
  return {
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    gatoConfig: { auth: { socialSignInForSuperadmin: true } },
    moduleEvents: [],
    moduleCommandHooks: [],
    env: (await import("@gatojs/env")).createEnv([]),
    authPlugins: [stubSocialProvider({ id: "stub", profile: stubProfile })],
    auditSinks: [],
    moduleSubscribers: [],
  };
});

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";

let world: { superadminId: string; orgA: string };

function cookiesOf(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .filter((entry) => entry !== "");
}

async function stubFlow(
  start: "/sign-in/social" | "/link-social",
  cookies: readonly string[],
): Promise<Response | null> {
  const headers = new Headers({
    origin: ORIGIN,
    "content-type": "application/json",
  });
  if (cookies.length > 0) {
    headers.set("cookie", cookies.join("; "));
  }
  const started = await auth.handler(
    new Request(`${ORIGIN}/api/auth${start}`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        provider: "stub",
        callbackURL: start === "/link-social" ? "/account" : "/dashboard",
        disableRedirect: true,
      }),
    }),
  );
  const { url } = (await started.clone().json()) as { url?: string };
  if (!url) {
    return null;
  }
  const state = new URL(url).searchParams.get("state") ?? "";
  return auth.handler(
    new Request(
      `${ORIGIN}/api/auth/callback/stub?code=stub-code&state=${encodeURIComponent(state)}`,
      {
        method: "GET",
        headers: { cookie: [...cookies, ...cookiesOf(started)].join("; ") },
      },
    ),
  );
}

async function sessionCookie(userId: string): Promise<string> {
  const session = await createSession({
    userId,
    activeOrganizationId: world.orgA,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return signed.split(";")[0] ?? "";
}

beforeEach(async () => {
  await resetDatabase();
  const superadmin = await createUser({
    email: "serwis@example.com",
    role: "superadmin",
  });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: superadmin.id, role: "owner" }],
  });
  world = { superadminId: superadmin.id, orgA: orgA.id };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("auth.socialSignInForSuperadmin: true", () => {
  it("a superadmin with a linked account completing the callback gets a session", async () => {
    await prisma.account.create({
      data: {
        userId: world.superadminId,
        providerId: "stub",
        accountId: "stub-account-1",
      },
    });

    const callback = await stubFlow("/sign-in/social", []);

    expect(callback?.headers.get("location")).toBe("/dashboard");
    expect(
      await prisma.session.count({ where: { userId: world.superadminId } }),
    ).toBe(1);
  });

  it("a superadmin calling linkSocial gets the account row", async () => {
    const cookie = await sessionCookie(world.superadminId);

    const callback = await stubFlow("/link-social", [cookie]);

    expect(callback?.headers.get("location")).toBe("/account");
    expect(
      await prisma.account.findMany({
        where: { providerId: "stub" },
        select: { userId: true },
      }),
    ).toEqual([{ userId: world.superadminId }]);
  });
});
