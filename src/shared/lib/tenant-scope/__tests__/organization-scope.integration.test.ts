import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import {
  TenantScopeError,
  runInOrganizationScope,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import {
  createInvitation,
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const hasAuditLogs = fs.existsSync(
  path.join(process.cwd(), "src/features/audit-logs/module.ts"),
);

type AuditLogWriter = {
  auditLog: {
    create(args: unknown): Promise<unknown>;
    count(args: unknown): Promise<number>;
  };
};

const EXPIRES_AT = new Date("2027-01-01T00:00:00.000Z");
const FINISHED_AT = new Date("2026-03-01T00:00:00.000Z");

let world: {
  orgA: { id: string };
  orgB: { id: string };
  invitationA: { id: string };
  invitationB: { id: string };
  setupA: { id: string };
  setupB: { id: string };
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
  const invitationA = await createInvitation({
    organizationId: orgA.id,
    inviterId: memberOfB.id,
    email: "invitee-a@example.com",
    expiresAt: EXPIRES_AT,
  });
  const invitationB = await createInvitation({
    organizationId: orgB.id,
    inviterId: memberOfB.id,
    email: "invitee-b@example.com",
    expiresAt: EXPIRES_AT,
  });
  const setupA = await prisma.organizationModuleSetup.create({
    data: {
      organizationId: orgA.id,
      moduleKey: "notes",
      moduleVersion: "1.0.0",
      finishedAt: FINISHED_AT,
    },
    select: { id: true },
  });
  const setupB = await prisma.organizationModuleSetup.create({
    data: {
      organizationId: orgB.id,
      moduleKey: "notes",
      moduleVersion: "1.0.0",
      finishedAt: FINISHED_AT,
    },
    select: { id: true },
  });
  world = {
    orgA,
    orgB,
    invitationA,
    invitationB,
    setupA,
    setupB,
    memberOfB,
  };
});

function invitationIdsOfB() {
  return withoutTenantScope("test: wiersze org B", () =>
    prisma.invitation.findMany({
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
      prisma.organizationModuleSetup.findMany({
        where: { organizationId: world.orgA.id },
        select: { id: true, organizationId: true },
      }),
    );

    expect(rows).toEqual([
      { id: world.setupA.id, organizationId: world.orgA.id },
    ]);
  });

  it("findMany przypięte do innej organizacji odrzuca TenantScopeError", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.invitation.findMany({ where: { organizationId: world.orgB.id } }),
    );

    await expect(result).rejects.toBeInstanceOf(TenantScopeError);
    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      model: "Invitation",
      operation: "findMany",
      message: "invitation.findMany outside job organization",
    });
  });

  it("create dla innej organizacji odrzuca i nie dodaje jej wiersza", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.organizationModuleSetup.create({
        data: {
          organizationId: world.orgB.id,
          moduleKey: "tasks",
          moduleVersion: "1.0.0",
          finishedAt: FINISHED_AT,
        },
      }),
    );

    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      model: "OrganizationModuleSetup",
      operation: "create",
      message: "organizationModuleSetup.create outside job organization",
    });
    const rowsOfB = await withoutTenantScope("test: wiersze org B", () =>
      prisma.organizationModuleSetup.findMany({
        where: { organizationId: world.orgB.id },
        select: { id: true },
      }),
    );
    expect(rowsOfB).toEqual([{ id: world.setupB.id }]);
  });

  it("create dla organizacji zadania zapisuje wiersz tylko w niej", async () => {
    await runInOrganizationScope(world.orgA.id, () =>
      prisma.organizationModuleSetup.create({
        data: {
          organizationId: world.orgA.id,
          moduleKey: "tasks",
          moduleVersion: "1.0.0",
          finishedAt: FINISHED_AT,
        },
      }),
    );

    expect(
      await prisma.organizationModuleSetup.count({
        where: { organizationId: world.orgA.id },
      }),
    ).toBe(2);
    expect(
      await prisma.organizationModuleSetup.count({
        where: { organizationId: world.orgB.id },
      }),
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

  it("organization.update innej organizacji z invitations.deleteMany odrzuca, a zaproszenie B zostaje", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.organization.update({
        where: { id: world.orgB.id },
        data: { invitations: { deleteMany: {} } },
      }),
    );

    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      message: "organization.update outside job organization",
    });
    expect(await invitationIdsOfB()).toEqual([{ id: world.invitationB.id }]);
  });

  it("organization.findMany z include invitations odrzuca", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.organization.findMany({ include: { invitations: true } }),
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

  it("invitation.update przypięte do A z inviter.update.members.deleteMany odrzuca, a członkostwo w B zostaje", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.invitation.update({
        where: { id: world.invitationA.id, organizationId: world.orgA.id },
        data: { inviter: { update: { members: { deleteMany: {} } } } },
      }),
    );

    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      model: "Invitation",
      operation: "update",
      message: "invitation.update outside job organization",
    });
    expect(await membershipsOfMemberOfB()).toEqual([
      { organizationId: world.orgB.id },
    ]);
  });
});

describe("zakres organizacji zadania: include", () => {
  it("łańcuch include inviter → members → organization z zaproszenia A odrzuca", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.invitation.findMany({
        where: { organizationId: world.orgA.id },
        include: {
          inviter: {
            include: { members: { include: { organization: true } } },
          },
        },
      }),
    );

    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      model: "Invitation",
      operation: "findMany",
      message: "invitation.findMany outside job organization",
    });
  });

  it("include organization na przypiętym zaproszeniu A zwraca organizację A", async () => {
    const invitation = await runInOrganizationScope(world.orgA.id, () =>
      prisma.invitation.findUnique({
        where: { id: world.invitationA.id, organizationId: world.orgA.id },
        include: { organization: { select: { id: true, name: true } } },
      }),
    );

    expect(invitation?.organization).toEqual({
      id: world.orgA.id,
      name: "Org A",
    });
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

  it("$executeRawUnsafe w zakresie odrzuca i nie usuwa zaproszeń B", async () => {
    const result = runInOrganizationScope(world.orgA.id, () =>
      prisma.$executeRawUnsafe(
        `DELETE FROM "invitations" WHERE "organization_id" = '${world.orgB.id}'`,
      ),
    );

    await expect(result).rejects.toMatchObject({
      name: "TenantScopeError",
      model: "$raw",
      operation: "$executeRawUnsafe",
      message: "$executeRawUnsafe is not allowed in an organization job",
    });
    expect(await invitationIdsOfB()).toEqual([{ id: world.invitationB.id }]);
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

describe.skipIf(!hasAuditLogs)("zakres organizacji zadania: pola Json", () => {
  // WHY: the auditLog model exists only with the audit-logs module; projects without it still type-check.
  const auditLogs = () => (prisma as unknown as AuditLogWriter).auditLog;

  beforeEach(async () => {
    await auditLogs().create({
      data: {
        organizationId: world.orgB.id,
        action: "created",
        entityType: "note",
      },
    });
  });

  it("log A z oldData wskazującym organizację B zapisuje się w A", async () => {
    const created = await runInOrganizationScope(world.orgA.id, () =>
      auditLogs().create({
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
      await auditLogs().count({ where: { organizationId: world.orgB.id } }),
    ).toBe(1);
  });
});
