import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import {
  lockForOrganization,
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

interface World {
  user: { id: string };
  orgA: { id: string };
  orgB: { id: string };
}

let world: World;

beforeEach(async () => {
  await resetDatabase();
  const user = await createUser({ email: "both@example.com" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: user.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: user.id, role: "member" }],
  });
  world = { user, orgA, orgB };
});

afterAll(async () => {
  await prisma.$disconnect();
});

function inA<T>(fn: () => Promise<T>): Promise<T> {
  return runInRequestOrganization({ organizationId: world.orgA.id }, fn);
}

describe("a request scope of organization A on Postgres", () => {
  it("reads the members of A with their organization and refuses those of B", async () => {
    const find = (organizationId: string) =>
      prisma.member.findMany({
        where: { organizationId },
        select: { role: true, organization: { select: { name: true } } },
      });

    await inA(async () => {
      await expect(find(world.orgA.id)).resolves.toEqual([
        { role: "owner", organization: { name: "Org A" } },
      ]);
      await expect(find(world.orgB.id)).rejects.toMatchObject({
        name: "TenantScopeError",
        model: "Member",
        operation: "findMany",
      });
    });
  });

  it("does not change a member of B", async () => {
    await expect(
      inA(() =>
        prisma.member.updateMany({
          where: { organizationId: world.orgB.id },
          data: { role: "owner" },
        }),
      ),
    ).rejects.toMatchObject({ name: "TenantScopeError" });

    await expect(
      prisma.member.findMany({
        where: { organizationId: world.orgB.id },
        select: { role: true },
      }),
    ).resolves.toEqual([{ role: "member" }]);
  });

  it("reads the memberships of a user in every organization only through an exit", async () => {
    const roles = () =>
      prisma.member.findMany({
        where: { userId: world.user.id },
        orderBy: { role: "asc" },
        select: { role: true },
      });

    await inA(async () => {
      await expect(roles()).rejects.toMatchObject({ name: "TenantScopeError" });
      await expect(withoutTenantScope("test: compare", roles)).resolves.toEqual(
        [{ role: "member" }, { role: "owner" }],
      );
    });
  });

  it("changes a user and returns only the membership of A", async () => {
    await expect(
      inA(() =>
        prisma.user.update({
          where: { id: world.user.id },
          data: { name: "New name" },
          select: {
            name: true,
            members: {
              where: { organizationId: world.orgA.id },
              select: { role: true },
            },
          },
        }),
      ),
    ).resolves.toEqual({ name: "New name", members: [{ role: "owner" }] });
  });

  it("refuses raw SQL in a transaction and runs it in an exit", async () => {
    await inA(() =>
      prisma.$transaction(async (tx) => {
        const one = () => tx.$queryRaw`SELECT 1 AS one`;

        await expect(
          (async () => await tx.$queryRaw`SELECT 1 AS one`)(),
        ).rejects.toMatchObject({
          name: "TenantScopeError",
          message:
            "$queryRaw is not allowed inside an organization request. Use withoutTenantScope(reason, …) and filter by organizationId in the SQL.",
        });
        await expect(withoutTenantScope("test: raw", one)).resolves.toEqual([
          { one: 1 },
        ]);
      }),
    );
  });

  it("takes the advisory lock of A and not the one of B", async () => {
    await inA(() =>
      prisma.$transaction(async (tx) => {
        const heldLocks = () =>
          withoutTenantScope(
            "test: locks of this transaction",
            () => tx.$queryRaw`
              SELECT count(*)::int AS locks FROM pg_locks
              WHERE locktype = 'advisory' AND granted AND pid = pg_backend_pid()`,
          );

        await expect(
          (async () => lockForOrganization(tx, world.orgB.id, "test.lock"))(),
        ).rejects.toMatchObject({
          name: "TenantScopeError",
          message:
            "$executeRaw is not allowed inside an organization request. Use withoutTenantScope(reason, …) and filter by organizationId in the SQL.",
        });
        await expect(heldLocks()).resolves.toEqual([{ locks: 0 }]);

        await lockForOrganization(tx, world.orgA.id, "test.lock");
        await expect(heldLocks()).resolves.toEqual([{ locks: 1 }]);
      }),
    );
  });
});
