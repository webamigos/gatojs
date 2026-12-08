import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { headerStore } = vi.hoisted(() => ({
  headerStore: { current: new Headers() },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => "pl"),
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/mailer", () => ({
  sendWelcomeSetPasswordEmail: vi.fn(async () => ({ data: null })),
  sendPasswordResetEmail: vi.fn(async () => undefined),
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
}));

import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { removeUserCommand } from "@/features/users/services/commands/remove-user-command";

let world: {
  a1: { id: string };
  u1: { id: string };
  keeper: { id: string };
  org1: { id: string };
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

beforeEach(async () => {
  await resetDatabase();
  const a1 = await createUser({ email: "a1@org1.example", role: "admin" });
  const u1 = await createUser({ email: "u1@org1.example" });
  const keeper = await createUser({ email: "keeper@org1.example" });
  const org1 = await createOrganization({
    name: "Org 1",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: a1.id, role: "member" },
      { userId: keeper.id, role: "owner" },
      { userId: u1.id, role: "member" },
    ],
  });
  world = { a1, u1, keeper, org1 };
  headerStore.current = await headersFor(a1.id, org1.id);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("audit rows of a user removal on real Postgres", () => {
  it("removing u1 writes exactly one user.removed row in the active organization with the admin as actor and u1 as entity", async () => {
    const result = await removeUserCommand({ userId: world.u1.id });

    expect(result).toEqual({ success: true, data: { userId: world.u1.id } });
    const rows = await withoutTenantScope("test assertion", () =>
      prisma.auditLog.findMany({ where: { action: "user.removed" } }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      organizationId: world.org1.id,
      userId: world.a1.id,
      entityType: "user",
      entityId: world.u1.id,
      serviceMode: false,
    });
    expect(JSON.stringify(rows[0])).not.toContain("u1@org1.example");
  });

  it("audit rows written earlier by the removed user remain with a null userId", async () => {
    await prisma.auditLog.create({
      data: {
        organizationId: world.org1.id,
        userId: world.u1.id,
        action: "note.created",
        entityType: "note",
        entityId: "n1",
      },
    });

    await removeUserCommand({ userId: world.u1.id });

    const earlier = await withoutTenantScope("test assertion", () =>
      prisma.auditLog.findMany({ where: { action: "note.created" } }),
    );
    expect(earlier).toHaveLength(1);
    expect(earlier[0]?.userId).toBeNull();
  });

  it("a refused removal of oneself writes no audit row", async () => {
    const result = await removeUserCommand({ userId: world.a1.id });

    expect(result).toMatchObject({ success: false, code: "users.self" });
    expect(
      await withoutTenantScope("test assertion", () => prisma.auditLog.count()),
    ).toBe(0);
  });

  it("a refused removal of the only owner writes no audit row", async () => {
    const result = await removeUserCommand({ userId: world.keeper.id });

    expect(result).toMatchObject({ success: false, code: "users.last-owner" });
    expect(
      await withoutTenantScope("test assertion", () => prisma.auditLog.count()),
    ).toBe(0);
  });
});
