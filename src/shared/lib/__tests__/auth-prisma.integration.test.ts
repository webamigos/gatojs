import { Client } from "pg";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { authPrisma, prisma } from "@/shared/lib/prisma";
import {
  runInOrganizationScope,
  runInRequestOrganization,
} from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const POOL_MARK = "tg-t3-one-pool";

let world: { user: { id: string }; orgA: { id: string }; orgB: { id: string } };

beforeEach(async () => {
  await resetDatabase();
  const user = await createUser({ email: "both@example.com" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [],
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

describe("authPrisma, the client of better-auth", () => {
  it("reads a membership of B by user inside the scope of A, where prisma refuses", async () => {
    const byUser = {
      where: { userId: world.user.id },
      select: { organizationId: true },
    };

    await runInRequestOrganization(
      { organizationId: world.orgA.id },
      async () => {
        await expect(authPrisma.member.findFirst(byUser)).resolves.toEqual({
          organizationId: world.orgB.id,
        });
        await expect(prisma.member.findFirst(byUser)).rejects.toMatchObject({
          name: "TenantScopeError",
        });
      },
    );
  });

  it("still refuses a query without an organization filter", async () => {
    await expect(
      authPrisma.organizationModuleSetup.findMany({}),
    ).rejects.toThrow(
      "Query OrganizationModuleSetup.findMany has no organizationId filter. Add an organization filter or use withoutTenantScope(reason, …).",
    );
  });

  it("still refuses a membership of B inside an organization job of A", async () => {
    await expect(
      runInOrganizationScope(world.orgA.id, () =>
        authPrisma.member.findFirst({ where: { userId: world.user.id } }),
      ),
    ).rejects.toThrow("member.findFirst outside job organization");
  });

  it.each([
    ["authPrisma", () => authPrisma],
    ["prisma", () => prisma],
  ])(
    "%s refuses a name of 101 characters and keeps the old one",
    async (_name, client) => {
      await expect(
        client().user.update({
          where: { id: world.user.id },
          data: { name: "n".repeat(101) },
        }),
      ).rejects.toMatchObject({
        name: "UserProfileRuleError",
        message: "user.name breaks the profile rules",
      });

      await expect(
        prisma.user.findUniqueOrThrow({
          where: { id: world.user.id },
          select: { name: true },
        }),
      ).resolves.toEqual({ name: "both" });
    },
  );
});

describe("the connection pool of the two clients", () => {
  it("with DATABASE_POOL_MAX=1 both answer over one connection", async () => {
    const observer = new Client({ connectionString: process.env.DATABASE_URL });
    const url = new URL(process.env.DATABASE_URL ?? "");
    url.searchParams.set("application_name", POOL_MARK);
    const cached = globalThis as unknown as {
      prisma?: unknown;
      authPrisma?: unknown;
    };
    const kept = { prisma: cached.prisma, authPrisma: cached.authPrisma };
    vi.stubEnv("DATABASE_URL", url.toString());
    vi.stubEnv("DATABASE_POOL_MAX", "1");
    vi.resetModules();
    delete cached.prisma;
    delete cached.authPrisma;
    const clients = await import("@/shared/lib/prisma");
    try {
      await observer.connect();
      const where = { id: world.user.id };

      await expect(clients.prisma.user.count({ where })).resolves.toBe(1);
      await expect(clients.authPrisma.user.count({ where })).resolves.toBe(1);

      const { rows } = await observer.query(
        "SELECT count(*)::int AS open FROM pg_stat_activity WHERE datname = current_database() AND application_name = $1",
        [POOL_MARK],
      );
      expect(rows).toEqual([{ open: 1 }]);
    } finally {
      await observer.end();
      await clients.prisma.$disconnect();
      Object.assign(cached, kept);
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
