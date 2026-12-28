import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const RECORD_ID = "01a27925-0900-7000-8000-000000000001";

let anna: string;
let basia: string;
let orgA: string;
let orgB: string;

beforeEach(async () => {
  await resetDatabase();
  ({ id: anna } = await createUser({ email: "anna@example.com" }));
  ({ id: basia } = await createUser({ email: "basia@example.com" }));
  ({ id: orgA } = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: anna, role: "owner" },
      { userId: basia, role: "member" },
    ],
  }));
  ({ id: orgB } = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: anna, role: "owner" }],
  }));
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function submitted(
  organizationId: string,
  actorUserId: string,
): Promise<string> {
  const { id } = await prisma.statusChange.create({
    data: {
      organizationId,
      workflow: "requests.sample",
      recordId: RECORD_ID,
      transition: "submit",
      fromStatus: "draft",
      toStatus: "submitted",
      reason: "Ready",
      actorUserId,
    },
    select: { id: true },
  });
  return id;
}

function historyOf(organizationId: string) {
  return prisma.statusChange.findMany({
    where: { organizationId },
    select: { id: true, actorUserId: true, toStatus: true, reason: true },
  });
}

describe("the status_changes table", () => {
  it("fills in a first row that has only a status", async () => {
    const row = await prisma.statusChange.create({
      data: {
        organizationId: orgA,
        workflow: "requests.sample",
        recordId: RECORD_ID,
        toStatus: "draft",
      },
    });

    expect(row).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/),
      organizationId: orgA,
      workflow: "requests.sample",
      recordId: "01a27925-0900-7000-8000-000000000001",
      transition: null,
      fromStatus: null,
      toStatus: "draft",
      reason: null,
      source: "user",
      actorUserId: null,
      serviceMode: false,
      impersonatedBy: null,
      createdAt: expect.any(Date),
      approvalRound: null,
      approvalFor: [],
      keptValues: null,
      importedAuthor: null,
    });
  });

  it("keeps the row without its actor when the account is deleted", async () => {
    const byBasia = await submitted(orgA, basia);
    const byAnna = await submitted(orgB, anna);

    await prisma.user.delete({ where: { id: basia } });

    expect(await historyOf(orgA)).toEqual([
      {
        id: byBasia,
        actorUserId: null,
        toStatus: "submitted",
        reason: "Ready",
      },
    ]);
    expect(await historyOf(orgB)).toEqual([
      { id: byAnna, actorUserId: anna, toStatus: "submitted", reason: "Ready" },
    ]);
  });

  it("loses only the rows of an organization that is deleted", async () => {
    await submitted(orgA, anna);
    const kept = await submitted(orgB, anna);

    await prisma.organization.delete({ where: { id: orgA } });

    expect(await historyOf(orgA)).toEqual([]);
    expect(await historyOf(orgB)).toEqual([
      { id: kept, actorUserId: anna, toStatus: "submitted", reason: "Ready" },
    ]);
  });
});
