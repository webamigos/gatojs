import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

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

vi.hoisted(() => {
  delete process.env.IMPERSONATION_SESSION_SECONDS;
});

import { auth } from "@/shared/lib/auth";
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

async function headersFor(userId: string, organizationId: string) {
  const session = await createSession({
    userId,
    activeOrganizationId: organizationId,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function startImpersonation() {
  await withImpersonationStart("TICKET-42", () =>
    auth.api.impersonateUser({
      headers: world.superadminHeaders,
      body: { userId: world.targetId },
    }),
  );
  return prisma.session.findFirstOrThrow({
    where: { userId: world.targetId, impersonatedBy: { not: null } },
    select: { createdAt: true, expiresAt: true },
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
  world = {
    superadminId: superadmin.id,
    targetId: target.id,
    superadminHeaders: await headersFor(superadmin.id, org.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("impersonation session duration with the default configuration", () => {
  it("expires 1800 seconds after the session was created", async () => {
    const row = await startImpersonation();

    const lifetimeMilliseconds =
      row.expiresAt.getTime() - row.createdAt.getTime();
    expect(Math.abs(lifetimeMilliseconds - 1_800_000)).toBeLessThan(1000);
  });

  it("does not shorten an ordinary sign-in session", async () => {
    const context = await auth.$context;

    const session = await context.internalAdapter.createSession(world.targetId);

    const lifetimeSeconds =
      (session.expiresAt.getTime() - session.createdAt.getTime()) / 1000;
    expect(lifetimeSeconds).toBeGreaterThan(86_400);
  });

  it("does not shorten the actor's own session", async () => {
    await startImpersonation();

    const actorSession = await prisma.session.findFirstOrThrow({
      where: { userId: world.superadminId },
      select: { createdAt: true, expiresAt: true },
    });
    const lifetimeSeconds =
      (actorSession.expiresAt.getTime() - actorSession.createdAt.getTime()) /
      1000;
    expect(lifetimeSeconds).toBeGreaterThan(1800);
  });
});
