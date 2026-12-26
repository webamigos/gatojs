import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { prisma } from "@/shared/lib/prisma";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import {
  contextOf,
  createWorld,
  inJobOf,
  inRequestOf,
  jobContextOf,
  type World,
} from "../../__tests__/transition-world-fixture";
import { deleteStatusHistory } from "../../api";

const RECORD_ID = "01a27925-0900-7000-8000-000000000001";
const OTHER_RECORD_ID = "01a27925-0900-7000-8000-000000000002";

let world: World;

function add(
  organizationId: string,
  workflow: string,
  recordId: string,
  toStatus: string,
) {
  return prisma.statusChange.create({
    data: { organizationId, workflow, recordId, toStatus },
  });
}

async function keptRows(organizationId: string): Promise<string[]> {
  const rows = await prisma.statusChange.findMany({
    where: { organizationId },
    select: { toStatus: true },
    orderBy: { toStatus: "asc" },
  });
  return rows.map(({ toStatus }) => toStatus);
}

beforeEach(async () => {
  world = await createWorld();
  await add(world.orgA, "requests.request", RECORD_ID, "deleted-1");
  await add(world.orgA, "requests.request", RECORD_ID, "deleted-2");
  await add(world.orgA, "requests.request", OTHER_RECORD_ID, "other-record");
  await add(world.orgA, "requests.payment", RECORD_ID, "other-workflow");
  await add(world.orgB, "requests.request", RECORD_ID, "other-organization");
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("deleteStatusHistory", () => {
  it("deletes only the rows of this record, workflow and organization", async () => {
    const anna = contextOf(world.anna, world.orgA);

    await inRequestOf(anna, () =>
      prisma.$transaction((tx) =>
        deleteStatusHistory(tx, requestWorkflow, anna, RECORD_ID),
      ),
    );

    expect(await keptRows(world.orgA)).toEqual([
      "other-record",
      "other-workflow",
    ]);
    expect(await keptRows(world.orgB)).toEqual(["other-organization"]);
  });

  it("works with the context of a job", async () => {
    const ctx = jobContextOf(world.orgA);

    await inJobOf(ctx, () =>
      prisma.$transaction((tx) =>
        deleteStatusHistory(tx, requestWorkflow, ctx, RECORD_ID),
      ),
    );

    expect(await keptRows(world.orgA)).toEqual([
      "other-record",
      "other-workflow",
    ]);
    expect(await keptRows(world.orgB)).toEqual(["other-organization"]);
  });

  it("keeps the history when the delete of the record rolls back", async () => {
    const anna = contextOf(world.anna, world.orgA);

    await expect(
      inRequestOf(anna, () =>
        prisma.$transaction(async (tx) => {
          await deleteStatusHistory(tx, requestWorkflow, anna, RECORD_ID);
          throw new Error("the record could not be deleted");
        }),
      ),
    ).rejects.toThrow("the record could not be deleted");

    expect(await keptRows(world.orgA)).toEqual([
      "deleted-1",
      "deleted-2",
      "other-record",
      "other-workflow",
    ]);
  });
});
