import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import {
  TenantScopeError,
  runInOrganizationScope,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

let world: {
  orgA: { id: string };
  orgB: { id: string };
  logA: { id: string };
  logB: { id: string };
  memberOfB: { id: string };
};

beforeEach(async () => {
  await resetDatabase();
  const memberOfB = await createUser({ email: "member-b@example.com" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: memberOfB.id, role: "member" }],
  });
  const logA = await prisma.auditLog.create({
    data: {
      organizationId: orgA.id,
      userId: memberOfB.id,
      action: "created",
      entityType: "note",
    },
    select: { id: true },
  });
  const logB = await prisma.auditLog.create({
    data: { organizationId: orgB.id, action: "created", entityType: "note" },
    select: { id: true },
  });
  world = { orgA, orgB, logA, logB, memberOfB };
});

function auditLogIdsOfB() {
  return withoutTenantScope("test: wiersze org B", () =>
    prisma.auditLog.findMany({
      where: { organizationId: world.orgB.id },
      select: { id: true },
    }),
  );
}

function membershipsOfMemberOfB() {
  return prisma.member.findMany({
    where: { userId: world.memberOfB.id },
    select: { organizationId: true },
  });
}

afterAll(async () => {
  await prisma.$disconnect();
});

describe("zakres organizacji zadania na kliencie Prisma z guardem", () => {
  it("findMany przypięte do organizacji zadania zwraca tylko jej wiersz", async () => {
    const rows = await runInOrganizationScope(world.orgA.id, () =>
      prisma.auditLog.findMany({
        where: { organizationId: world.orgA.id },
        select: { id: true, organizationId: true },
      }),
    );

    expect(rows).toEqual([
      { id: world.logA.id, organizationId: world.orgA.id },
    ]);
  });

  it("findMany przypięte do innej organizacji odrzuca TenantScopeError", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.auditLog.findMany({ where: { organizationId: world.orgB.id } }),
    );

    await expect(result).rejects.toBeInstanceOf(TenantScopeError);
    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      model: "AuditLog",
      operation: "findMany",
      message: "auditLog.findMany outside job organization",
    });
  });

  it("create dla innej organizacji odrzuca i nie dodaje jej wiersza", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.auditLog.create({
        data: {
          organizationId: world.orgB.id,
          action: "created",
          entityType: "note",
        },
      }),
    );

    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      model: "AuditLog",
      operation: "create",
      message: "auditLog.create outside job organization",
    });
    const rowsOfB = await withoutTenantScope("test: wiersze org B", () =>
      prisma.auditLog.findMany({
        where: { organizationId: world.orgB.id },
        select: { id: true },
      }),
    );
    expect(rowsOfB).toEqual([{ id: world.logB.id }]);
  });

  it("create dla organizacji zadania zapisuje wiersz tylko w niej", async () => {
    await runInOrganizationScope(world.orgA.id, () =>
      prisma.auditLog.create({
        data: {
          organizationId: world.orgA.id,
          action: "updated",
          entityType: "note",
        },
      }),
    );

    expect(
      await prisma.auditLog.count({ where: { organizationId: world.orgA.id } }),
    ).toBe(2);
    expect(
      await prisma.auditLog.count({ where: { organizationId: world.orgB.id } }),
    ).toBe(1);
  });
});

describe("zakres organizacji zadania: wiersz Organization", () => {
  it("organization.delete innej organizacji odrzuca, a organizacja B nadal istnieje", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.organization.delete({ where: { id: world.orgB.id } }),
    );

    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      model: "Organization",
      operation: "delete",
      message: "organization.delete outside job organization",
    });
    expect(
      await prisma.organization.findMany({
        where: { id: world.orgB.id },
        select: { name: true },
      }),
    ).toEqual([{ name: "Org B" }]);
  });

  it("organization.update innej organizacji z auditLogs.deleteMany odrzuca, a log B zostaje", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.organization.update({
        where: { id: world.orgB.id },
        data: { auditLogs: { deleteMany: {} } },
      }),
    );

    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      message: "organization.update outside job organization",
    });
    expect(await auditLogIdsOfB()).toEqual([{ id: world.logB.id }]);
  });

  it("organization.findMany z include apiKeys odrzuca", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.organization.findMany({ include: { apiKeys: true } }),
    );

    await expect(result).rejects.toBeInstanceOf(TenantScopeError);
    await expect(result).rejects.toMatchObject({
      message: "organization.findMany outside job organization",
    });
  });

  it("organization.findUnique przypięte do organizacji zadania zwraca organizację A", async () => {
    const organization = await runInOrganizationScope(world.orgA.id, () =>
      prisma.organization.findUnique({
        where: { id: world.orgA.id },
        select: { id: true, name: true },
      }),
    );

    expect(organization).toEqual({ id: world.orgA.id, name: "Org A" });
  });
});

describe("zakres organizacji zadania: modele tożsamości i zagnieżdżone zapisy", () => {
  it("user.update z members.deleteMany odrzuca, a członkostwo w B zostaje", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.user.update({
        where: { id: world.memberOfB.id },
        data: { members: { deleteMany: {} } },
      }),
    );

    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      model: "User",
      operation: "update",
      message: "user.update outside job organization",
    });
    expect(await membershipsOfMemberOfB()).toEqual([
      { organizationId: world.orgB.id },
    ]);
  });

  it("auditLog.update przypięty do A z user.update.members.deleteMany odrzuca, a członkostwo w B zostaje", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.auditLog.update({
        where: { organizationId: world.orgA.id, id: world.logA.id },
        data: { user: { update: { members: { deleteMany: {} } } } },
      }),
    );

    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      model: "AuditLog",
      operation: "update",
      message: "auditLog.update outside job organization",
    });
    expect(await membershipsOfMemberOfB()).toEqual([
      { organizationId: world.orgB.id },
    ]);
  });
});

describe("zakres organizacji zadania: include", () => {
  it("łańcuch include user → members → organization z logu A odrzuca", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.auditLog.findMany({
        where: { organizationId: world.orgA.id },
        include: {
          user: { include: { members: { include: { organization: true } } } },
        },
      }),
    );

    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      model: "AuditLog",
      operation: "findMany",
      message: "auditLog.findMany outside job organization",
    });
  });

  it("include organization na przypiętym logu A zwraca organizację A", async () => {
    const log = await runInOrganizationScope(world.orgA.id, () =>
      prisma.auditLog.findUnique({
        where: { id: world.logA.id, organizationId: world.orgA.id },
        include: { organization: { select: { id: true, name: true } } },
      }),
    );

    expect(log?.organization).toEqual({ id: world.orgA.id, name: "Org A" });
  });
});

describe("zakres organizacji zadania: surowy SQL", () => {
  it("$queryRaw poza zakresem działa", async () => {
    expect(await prisma.$queryRaw`SELECT 1 AS one`).toEqual([{ one: 1 }]);
  });

  it("$queryRaw w zakresie odrzuca TenantScopeError", async () => {
    const result = runInOrganizationScope(
      world.orgA.id,
      () => prisma.$queryRaw`SELECT 1 AS one`,
    );

    await expect(result).rejects.toBeInstanceOf(TenantScopeError);
    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      model: "$raw",
      operation: "$queryRaw",
      message: "$queryRaw is not allowed in an organization job",
    });
  });

  it("$executeRawUnsafe w zakresie odrzuca i nie usuwa logów B", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.$executeRawUnsafe(
        `DELETE FROM "audit_logs" WHERE "organization_id" = '${world.orgB.id}'`,
      ),
    );

    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      model: "$raw",
      operation: "$executeRawUnsafe",
      message: "$executeRawUnsafe is not allowed in an organization job",
    });
    expect(await auditLogIdsOfB()).toEqual([{ id: world.logB.id }]);
  });

  it("tx.$executeRaw w interaktywnej transakcji w zakresie odrzuca", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.$transaction(async (tx) => tx.$executeRaw`SELECT 1`),
    );

    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      model: "$raw",
      operation: "$executeRaw",
      message: "$executeRaw is not allowed in an organization job",
    });
  });
});

describe("zakres organizacji zadania: pola Json", () => {
  it("log A z oldData wskazującym organizację B zapisuje się w A", async () => {
    const created = await runInOrganizationScope(world.orgA.id, () =>
      prisma.auditLog.create({
        data: {
          organizationId: world.orgA.id,
          action: "updated",
          entityType: "note",
          oldData: { organizationId: world.orgB.id },
        },
        select: { organizationId: true, oldData: true },
      }),
    );

    expect(created).toEqual({
      organizationId: world.orgA.id,
      oldData: { organizationId: world.orgB.id },
    });
    expect(
      await prisma.auditLog.count({ where: { organizationId: world.orgB.id } }),
    ).toBe(1);
  });
});
