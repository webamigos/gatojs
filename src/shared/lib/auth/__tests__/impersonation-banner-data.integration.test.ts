import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { headerStore } = vi.hoisted(() => ({
  headerStore: { current: new Headers() },
}));

vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));
vi.mock("@/shared/lib/mailer", () => ({
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
  sendPasswordResetEmail: vi.fn(async () => undefined),
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current),
  cookies: vi.fn(),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "pl") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

import { auth } from "@/shared/lib/auth";
import { getCurrentUserWithImpersonation } from "@/shared/lib/auth/helpers";
import { withImpersonationStart } from "@/shared/lib/auth/impersonation-start-scope";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

let world: {
  superadminId: string;
  targetId: string;
  superadminHeaders: Headers;
};

async function cookieFor(token: string): Promise<Headers> {
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function headersFor(userId: string, organizationId: string) {
  const session = await createSession({
    userId,
    activeOrganizationId: organizationId,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  return cookieFor(token);
}

async function startImpersonationHeaders(reason: string): Promise<Headers> {
  await withImpersonationStart(reason, () =>
    auth.api.impersonateUser({
      headers: world.superadminHeaders,
      body: { userId: world.targetId },
    }),
  );
  const row = await prisma.session.findFirstOrThrow({
    where: { userId: world.targetId, impersonatedBy: { not: null } },
    select: { token: true },
  });
  return cookieFor(row.token);
}

beforeEach(async () => {
  await resetDatabase();
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const target = await createUser({ email: "target@a.example" });
  const org = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: target.id, role: "member" }],
  });
  world = {
    superadminId: superadmin.id,
    targetId: target.id,
    superadminHeaders: await headersFor(superadmin.id, org.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("getCurrentUserWithImpersonation on the real auth", () => {
  it("gives the impersonating session its actor, reason and expiry read from the session row", async () => {
    headerStore.current = await startImpersonationHeaders("TICKET-42");
    const row = await prisma.session.findFirstOrThrow({
      where: { userId: world.targetId, impersonatedBy: { not: null } },
      select: { expiresAt: true },
    });

    const result = await getCurrentUserWithImpersonation();

    expect(result.user?.id).toBe(world.targetId);
    expect(result.impersonatedBy).toBe(world.superadminId);
    expect(result.impersonationReason).toBe("TICKET-42");
    expect(result.expiresAt?.toISOString()).toBe(row.expiresAt.toISOString());
  });

  it("returns the reason of its own session when two impersonations run side by side", async () => {
    const other = await createUser({ email: "other@a.example" });
    const org = await prisma.organization.findFirstOrThrow({
      select: { id: true },
    });
    await prisma.member.create({
      data: { userId: other.id, organizationId: org.id, role: "member" },
    });
    const first = await startImpersonationHeaders("FIRST");
    await withImpersonationStart("SECOND", () =>
      auth.api.impersonateUser({
        headers: world.superadminHeaders,
        body: { userId: other.id },
      }),
    );

    headerStore.current = first;

    expect((await getCurrentUserWithImpersonation()).impersonationReason).toBe(
      "FIRST",
    );
  });

  it("gives the target's own ordinary session no reason, even when a row of another session carries one", async () => {
    await startImpersonationHeaders("TICKET-42");
    const targetHeaders = await headersFor(
      world.targetId,
      (await prisma.organization.findFirstOrThrow({ select: { id: true } })).id,
    );
    headerStore.current = targetHeaders;

    const result = await getCurrentUserWithImpersonation();

    expect(result.user?.id).toBe(world.targetId);
    expect(result.impersonatedBy).toBeNull();
    expect(result.impersonationReason).toBeNull();
  });

  it("returns an empty result for a request with no session", async () => {
    headerStore.current = new Headers();

    await expect(getCurrentUserWithImpersonation()).resolves.toEqual({
      user: null,
      impersonatedBy: null,
      expiresAt: null,
      impersonationReason: null,
    });
  });

  it("the getSession response itself does not carry the reason", async () => {
    const headers = await startImpersonationHeaders("TICKET-42");

    const session = await auth.api.getSession({
      headers,
      query: { disableCookieCache: true },
    });

    expect(JSON.stringify(session)).not.toContain("TICKET-42");
  });
});
