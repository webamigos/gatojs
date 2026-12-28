import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import { createWorld, type World } from "./transition-world-fixture";

const ROW_ID = "01a27925-0900-7000-8000-0000000000c1";
const RECORD_ID = "01a27925-0900-7000-8000-000000000001";
const ROUND = "round-1";
const TAKEN = { code: "P2002" };

let world: World;

beforeEach(async () => {
  world = await createWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function approvalRow(
  organizationId: string,
  actorUserId: string,
  approvalRound?: string,
) {
  return prisma.statusChange.create({
    data: {
      organizationId,
      actorUserId,
      approvalRound,
      workflow: "requests.sample",
      recordId: RECORD_ID,
      transition: "approve",
      fromStatus: "submitted",
      toStatus: "submitted",
    },
  });
}

describe("a history row written before the approvals", () => {
  beforeEach(async () => {
    await prisma.$executeRaw`
      INSERT INTO status_changes (id, organization_id, workflow, record_id, to_status)
      VALUES (${ROW_ID}::uuid, ${world.orgA}::uuid, 'requests.sample', ${RECORD_ID}::uuid, 'draft')`;
  });

  it("has an empty list of permissions and empty other columns in the database", async () => {
    const rows = await prisma.$queryRaw`
      SELECT approval_round, approval_for, kept_values, imported_author
        FROM status_changes
       WHERE id = ${ROW_ID}::uuid`;

    expect(rows).toEqual([
      {
        approval_round: null,
        approval_for: [],
        kept_values: null,
        imported_author: null,
      },
    ]);
  });

  it("is read with the same empty values", async () => {
    expect(
      await prisma.statusChange.findMany({
        where: { organizationId: world.orgA },
        select: {
          id: true,
          approvalRound: true,
          approvalFor: true,
          keptValues: true,
          importedAuthor: true,
        },
      }),
    ).toEqual([
      {
        id: ROW_ID,
        approvalRound: null,
        approvalFor: [],
        keptValues: null,
        importedAuthor: null,
      },
    ]);
  });
});

describe("the approvals of one round", () => {
  it("cannot have the same person twice", async () => {
    await approvalRow(world.orgA, world.anna, ROUND);

    await expect(
      approvalRow(world.orgA, world.anna, ROUND),
    ).rejects.toMatchObject(TAKEN);
  });

  it("can have another person, another round and another organization", async () => {
    await approvalRow(world.orgA, world.anna, ROUND);
    await approvalRow(world.orgA, world.basia, ROUND);
    await approvalRow(world.orgA, world.anna, "round-2");
    await approvalRow(world.orgB, world.anna, ROUND);

    expect(
      await prisma.statusChange.count({
        where: { organizationId: world.orgA },
      }),
    ).toBe(3);
    expect(
      await prisma.statusChange.count({
        where: { organizationId: world.orgB },
      }),
    ).toBe(1);
  });

  it("do not limit the changes of one person outside a round", async () => {
    await approvalRow(world.orgA, world.anna);
    await approvalRow(world.orgA, world.anna);

    expect(
      await prisma.statusChange.count({
        where: { organizationId: world.orgA, approvalRound: null },
      }),
    ).toBe(2);
  });
});

describe("the mail setting of a person", () => {
  function setting(organizationId: string, userId: string) {
    return prisma.workflowMailSetting.create({
      data: { organizationId, userId },
    });
  }

  function peopleIn(organizationId: string) {
    return prisma.workflowMailSetting.findMany({
      where: { organizationId },
      select: { userId: true },
    });
  }

  it("is on and has no mail sent yet", async () => {
    expect(await setting(world.orgA, world.anna)).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/),
      organizationId: world.orgA,
      userId: world.anna,
      enabled: true,
      lastSentAt: null,
    });
  });

  it("exists once per person and organization", async () => {
    await setting(world.orgA, world.anna);
    await setting(world.orgA, world.basia);
    await setting(world.orgB, world.anna);

    await expect(setting(world.orgA, world.anna)).rejects.toMatchObject(TAKEN);
  });

  it("goes with the account and with the organization", async () => {
    await setting(world.orgA, world.anna);
    await setting(world.orgA, world.basia);
    await setting(world.orgB, world.anna);

    await prisma.user.delete({ where: { id: world.basia } });
    expect(await peopleIn(world.orgA)).toEqual([{ userId: world.anna }]);

    await prisma.organization.delete({ where: { id: world.orgA } });
    expect(await peopleIn(world.orgA)).toEqual([]);
    expect(await peopleIn(world.orgB)).toEqual([{ userId: world.anna }]);
  });
});
