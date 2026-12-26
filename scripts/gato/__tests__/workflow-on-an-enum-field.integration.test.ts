import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import {
  contextOf,
  createWorld,
  historyOf,
  inRequestOf,
  type World,
} from "@/features/workflows/__tests__/transition-world-fixture";
import {
  applyTransition,
  runTransition,
  startWorkflow,
} from "@/features/workflows/api";
import type { TransitionInput } from "@/features/workflows/contracts/transition.schemas";
import { defineWorkflow } from "@/features/workflows/define-workflow";
import { prisma } from "@/shared/lib/prisma";

const visibility = defineWorkflow({
  key: "requests.visibility",
  model: "Upload",
  field: "visibility",
  initial: "ORGANIZATION",
  statuses: {
    ORGANIZATION: { labelKey: "organization", badge: "outline" },
    PUBLIC: { labelKey: "public", badge: "success" },
  },
  transitions: {
    publish: {
      from: ["ORGANIZATION"],
      to: "PUBLIC",
      permission: "organizations.manage-settings",
      labelKey: "publish",
      refuse: (upload, { userId }) =>
        upload.uploadedById === userId ? "requests.own-upload" : null,
    },
  },
});

let world: World;

beforeEach(async () => {
  world = await createWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function createUpload(
  organizationId: string,
  uploadedById: string,
  key: string,
): Promise<string> {
  const { id } = await prisma.upload.create({
    data: {
      organizationId,
      uploadedById,
      key,
      purpose: "attachment",
      fileName: "file.pdf",
      mimeType: "application/pdf",
      size: 1,
      visibility: "ORGANIZATION",
    },
  });
  return id;
}

function visibilitiesOf(organizationId: string) {
  return prisma.upload.findMany({
    where: { organizationId },
    select: { id: true, visibility: true },
  });
}

function publish(recordId: string): TransitionInput {
  return { recordId, transition: "publish", from: "ORGANIZATION" };
}

function apply(input: TransitionInput) {
  const anna = contextOf(world.anna, world.orgA);
  return inRequestOf(anna, () =>
    prisma.$transaction((tx) => applyTransition(tx, visibility, anna, input)),
  );
}

describe("a workflow on a Prisma enum", () => {
  it("starts and changes the status with two history rows", async () => {
    const upload = await createUpload(world.orgA, world.basia, "a");
    const anna = contextOf(world.anna, world.orgA);

    await inRequestOf(anna, () =>
      prisma.$transaction((tx) => startWorkflow(tx, visibility, anna, upload)),
    );
    const result = await inRequestOf(anna, () =>
      runTransition(visibility, anna, publish(upload), async () => undefined),
    );

    expect(result).toEqual({
      success: true,
      data: {
        workflow: "requests.visibility",
        recordId: upload,
        statusChangeId: expect.any(String),
        transition: "publish",
        from: "ORGANIZATION",
        to: "PUBLIC",
      },
    });
    expect(await visibilitiesOf(world.orgA)).toEqual([
      { id: upload, visibility: "PUBLIC" },
    ]);
    expect(await historyOf(world.orgA)).toMatchObject([
      { transition: null, fromStatus: null, toStatus: "ORGANIZATION" },
      {
        transition: "publish",
        fromStatus: "ORGANIZATION",
        toStatus: "PUBLIC",
      },
    ]);
  });

  it("refuses a status that changed", async () => {
    const upload = await createUpload(world.orgA, world.basia, "a");
    await apply(publish(upload));

    await expect(apply(publish(upload))).rejects.toMatchObject({
      code: "workflows.status-changed",
    });
    expect(await historyOf(world.orgA)).toHaveLength(1);
  });

  it("refuses a status outside the enum before it reaches the database", async () => {
    const upload = await createUpload(world.orgA, world.basia, "a");

    await expect(
      apply({ ...publish(upload), from: "DRAFT" }),
    ).rejects.toMatchObject({ code: "workflows.transition-not-allowed" });
  });

  it("asks refuse about the record and rolls back", async () => {
    const own = await createUpload(world.orgA, world.anna, "a");

    await expect(apply(publish(own))).rejects.toMatchObject({
      code: "requests.own-upload",
    });
    expect(await visibilitiesOf(world.orgA)).toEqual([
      { id: own, visibility: "ORGANIZATION" },
    ]);
  });

  it("does not find a record of another organization", async () => {
    const foreign = await createUpload(world.orgB, world.celina, "b");

    await expect(apply(publish(foreign))).rejects.toMatchObject({
      code: "workflows.record-not-found",
    });
    expect(await visibilitiesOf(world.orgB)).toEqual([
      { id: foreign, visibility: "ORGANIZATION" },
    ]);
  });
});
