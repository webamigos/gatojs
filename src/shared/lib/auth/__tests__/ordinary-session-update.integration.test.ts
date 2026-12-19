import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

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
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

let world: { targetId: string; organizationId: string };

beforeEach(async () => {
  await resetDatabase();
  const target = await createUser({ email: "target@a.example" });
  const org = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: target.id, role: "member" }],
  });
  world = { targetId: target.id, organizationId: org.id };
});

afterAll(async () => {
  await prisma.$disconnect();
});

const LITERAL_EXPIRY = new Date("2031-05-06T07:08:09.000Z");

async function ordinarySession() {
  return createSession({
    userId: world.targetId,
    activeOrganizationId: world.organizationId,
  });
}

describe("an ordinary session update", () => {
  it("writes the given expiry through the internal adapter without a request context", async () => {
    const ordinary = await ordinarySession();
    const { token } = await prisma.session.findUniqueOrThrow({
      where: { id: ordinary.id },
      select: { token: true },
    });

    const context = await auth.$context;
    await context.internalAdapter.updateSession(token, {
      expiresAt: LITERAL_EXPIRY,
    });

    const after = await prisma.session.findUniqueOrThrow({
      where: { id: ordinary.id },
      select: { expiresAt: true },
    });
    expect(after.expiresAt.toISOString()).toBe("2031-05-06T07:08:09.000Z");
  });

  it("keeps the given expiry when the request carries no session cookie", async () => {
    const hook = auth.options.databaseHooks?.session?.update?.before;
    const requestWithoutCookie = {
      getSignedCookie: vi.fn(async () => null),
      context: {
        authCookies: { sessionToken: { name: "better-auth.session_token" } },
        secret: "irrelevant",
      },
    };

    const result = await hook?.(
      { expiresAt: LITERAL_EXPIRY },
      requestWithoutCookie as never,
    );

    const written = { expiresAt: LITERAL_EXPIRY, ...(result?.data ?? {}) };
    expect(written.expiresAt.toISOString()).toBe("2031-05-06T07:08:09.000Z");
  });
});
