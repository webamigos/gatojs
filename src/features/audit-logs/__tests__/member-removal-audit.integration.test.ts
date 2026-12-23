import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentSession } = vi.hoisted(() => ({
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string };
    },
  },
}));

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => "en"),
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: {
    api: { getSession: async () => currentSession.value },
    options: { secondaryStorage: undefined },
  },
}));

import { removeUserCommand } from "@/features/users/services/commands/remove-user-command";
import { prisma } from "@/shared/lib/prisma";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { adminRemove } from "../../../../scripts/lib/admin-remove";

type Ids = { id: string };

let admin: Ids;
let owner: Ids;
let u: Ids;
let orgA: Ids;
let orgB: Ids;
let orgC: Ids;
let memberInA: Ids;
let memberInB: Ids;

function memberRemovedRows() {
  return withoutTenantScope("test assertion", () =>
    prisma.auditLog.findMany({
      where: { action: "member.removed" },
      select: {
        organizationId: true,
        userId: true,
        entityType: true,
        entityId: true,
        oldData: true,
      },
      orderBy: { organization: { createdAt: "asc" } },
    }),
  );
}

function addU(organization: Ids, role: string): Promise<Ids> {
  return prisma.member.create({
    data: { organizationId: organization.id, userId: u.id, role },
    select: { id: true },
  });
}

beforeEach(async () => {
  await resetDatabase();
  admin = await createUser({ email: "admin@c.example", role: "admin" });
  owner = await createUser({ email: "owner@both.example" });
  u = await createUser({ email: "u@both.example" });
  const ownedByOwner = [{ userId: owner.id, role: "owner" as const }];
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: ownedByOwner,
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: ownedByOwner,
  });
  orgC = await createOrganization({
    name: "Org C",
    createdAt: new Date("2026-03-01T00:00:00.000Z"),
    members: [{ userId: admin.id, role: "owner" }],
  });
  memberInA = await addU(orgA, "member");
  memberInB = await addU(orgB, "admin");
  const session = await createSession({
    userId: admin.id,
    activeOrganizationId: orgC.id,
  });
  currentSession.value = {
    user: { id: admin.id, role: "admin" },
    session: { id: session.id, activeOrganizationId: orgC.id },
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the member.removed rows of a removed account", () => {
  it("of an admin working in C are one in A and one in B, each with its own membership", async () => {
    const result = await removeUserCommand({ userId: u.id });

    expect(result.success).toBe(true);
    expect(await memberRemovedRows()).toEqual([
      {
        organizationId: orgA.id,
        userId: admin.id,
        entityType: "member",
        entityId: memberInA.id,
        oldData: { userId: u.id, role: "member" },
      },
      {
        organizationId: orgB.id,
        userId: admin.id,
        entityType: "member",
        entityId: memberInB.id,
        oldData: { userId: u.id, role: "admin" },
      },
    ]);
  });

  it("of a removal inside the request scope of C are still one in A and one in B", async () => {
    const result = await runInRequestOrganization(
      { organizationId: orgC.id },
      () => removeUserCommand({ userId: u.id }),
    );

    expect(result).toEqual({ success: true, data: { userId: u.id } });
    expect(await memberRemovedRows()).toEqual([
      {
        organizationId: orgA.id,
        userId: admin.id,
        entityType: "member",
        entityId: memberInA.id,
        oldData: { userId: u.id, role: "member" },
      },
      {
        organizationId: orgB.id,
        userId: admin.id,
        entityType: "member",
        entityId: memberInB.id,
        oldData: { userId: u.id, role: "admin" },
      },
    ]);
  });

  it("of the admin:remove script are one in A and one in B, without an actor", async () => {
    await adminRemove({
      email: "u@both.example",
      yes: true,
      confirm: async () => false,
    });

    expect(await memberRemovedRows()).toEqual([
      {
        organizationId: orgA.id,
        userId: null,
        entityType: "member",
        entityId: memberInA.id,
        oldData: { userId: u.id, role: "member" },
      },
      {
        organizationId: orgB.id,
        userId: null,
        entityType: "member",
        entityId: memberInB.id,
        oldData: { userId: u.id, role: "admin" },
      },
    ]);
  });

  it("of a second removal of the same account do not appear", async () => {
    await removeUserCommand({ userId: u.id });
    const second = await removeUserCommand({ userId: u.id });

    expect(second).toMatchObject({
      success: false,
      code: "users.user-not-found",
    });
    expect(await memberRemovedRows()).toHaveLength(2);
  });

  it("of a refused removal do not appear", async () => {
    await prisma.member.delete({ where: { id: memberInA.id } });

    const result = await removeUserCommand({ userId: owner.id });

    expect(result).toMatchObject({ success: false, code: "users.last-owner" });
    expect(await memberRemovedRows()).toEqual([]);
  });
});
