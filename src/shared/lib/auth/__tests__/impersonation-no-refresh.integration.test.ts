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
  redirect: vi.fn((args: unknown) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { args });
  }),
}));

vi.hoisted(() => {
  delete process.env.IMPERSONATION_SESSION_SECONDS;
});

import { auth } from "@/shared/lib/auth";
import { withImpersonationStart } from "@/shared/lib/auth/impersonation-start-scope";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const TWO_DAYS_MILLISECONDS = 2 * 86_400_000;

let world: {
  superadminId: string;
  targetId: string;
  organizationId: string;
  superadminHeaders: Headers;
};

async function signedTokenCookie(token: string): Promise<string> {
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return cookie.split(";")[0] ?? "";
}

async function headersForSession(sessionId: string) {
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
    select: { token: true },
  });
  return new Headers({ cookie: await signedTokenCookie(token) });
}

async function startImpersonationHeaders(): Promise<Headers> {
  await withImpersonationStart("TICKET-42", () =>
    auth.api.impersonateUser({
      headers: world.superadminHeaders,
      body: { userId: world.targetId },
    }),
  );
  const row = await prisma.session.findFirstOrThrow({
    where: { userId: world.targetId, impersonatedBy: { not: null } },
    select: { id: true },
  });
  return headersForSession(row.id);
}

async function ageSession(sessionId: string, expiresAt?: Date) {
  const row = await prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
    select: { createdAt: true, updatedAt: true },
  });
  await prisma.session.update({
    where: { id: sessionId },
    data: {
      createdAt: new Date(row.createdAt.getTime() - TWO_DAYS_MILLISECONDS),
      updatedAt: new Date(row.updatedAt.getTime() - TWO_DAYS_MILLISECONDS),
      ...(expiresAt ? { expiresAt } : {}),
    },
  });
}

async function impersonationRow() {
  return prisma.session.findFirstOrThrow({
    where: { userId: world.targetId, impersonatedBy: { not: null } },
    select: { id: true, createdAt: true, expiresAt: true },
  });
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
  const actorSession = await createSession({
    userId: superadmin.id,
    activeOrganizationId: org.id,
  });
  world = {
    superadminId: superadmin.id,
    targetId: target.id,
    organizationId: org.id,
    superadminHeaders: await headersForSession(actorSession.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("an impersonation session older than the session update age", () => {
  it("keeps its expiry when read through getOrgContext", async () => {
    headerStore.current = await startImpersonationHeaders();
    const started = await impersonationRow();
    await ageSession(started.id);
    const aged = await impersonationRow();

    const context = await getOrgContext();

    expect(context.userId).toBe(world.targetId);
    const after = await impersonationRow();
    expect(after.expiresAt.getTime()).toBe(aged.expiresAt.getTime());
    expect(
      Math.abs(
        after.expiresAt.getTime() - (started.createdAt.getTime() + 1_800_000),
      ),
    ).toBeLessThan(1000);
  });

  it("keeps its expiry on a non-cached auth.api.getSession read", async () => {
    const cookieHeaders = await startImpersonationHeaders();
    const started = await impersonationRow();
    await ageSession(started.id);
    const aged = await impersonationRow();

    const session = await auth.api.getSession({
      headers: cookieHeaders,
      query: { disableCookieCache: true },
    });

    expect(session?.user.id).toBe(world.targetId);
    const after = await impersonationRow();
    expect(after.expiresAt.getTime()).toBe(aged.expiresAt.getTime());
  });

  it("keeps its expiry after repeated reads", async () => {
    const cookieHeaders = await startImpersonationHeaders();
    const started = await impersonationRow();
    await ageSession(started.id);
    const aged = await impersonationRow();

    for (let read = 0; read < 3; read += 1) {
      await auth.api.getSession({
        headers: cookieHeaders,
        query: { disableCookieCache: true },
      });
    }

    const after = await impersonationRow();
    expect(after.expiresAt.getTime()).toBe(aged.expiresAt.getTime());
  });
});

describe("an ordinary session older than the session update age", () => {
  it("is refreshed: its expiry moves forward on a non-cached read", async () => {
    const ordinary = await createSession({
      userId: world.targetId,
      activeOrganizationId: world.organizationId,
    });
    const headers = await headersForSession(ordinary.id);
    await ageSession(ordinary.id, new Date(Date.now() + 5 * 86_400_000));
    const aged = await prisma.session.findUniqueOrThrow({
      where: { id: ordinary.id },
      select: { expiresAt: true },
    });

    const session = await auth.api.getSession({
      headers,
      query: { disableCookieCache: true },
    });

    expect(session?.user.id).toBe(world.targetId);
    const after = await prisma.session.findUniqueOrThrow({
      where: { id: ordinary.id },
      select: { expiresAt: true },
    });
    expect(after.expiresAt.getTime()).toBeGreaterThan(
      aged.expiresAt.getTime() + 86_400_000,
    );
  });
});
