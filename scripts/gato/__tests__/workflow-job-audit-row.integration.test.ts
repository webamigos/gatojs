import { afterAll, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { requestWorkflow } from "@/features/workflows/__tests__/request-workflow-fixture";
import {
  createRequest,
  createWorld,
  historyOf,
  inJobOf,
  jobContextOf,
  type World,
} from "@/features/workflows/__tests__/transition-world-fixture";
import { runSystemTransition } from "@/features/workflows/api";
import { prisma } from "@/shared/lib/prisma";

let world: World;

beforeEach(async () => {
  world = await createWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function auditedAfterJobOf({ isDeleted }: { isDeleted: boolean }) {
  const { id } = await createRequest(world.orgA, world.anna, "submitted");
  const ctx = jobContextOf(world.orgA, { actorUserId: world.basia });
  if (isDeleted) {
    await prisma.user.delete({ where: { id: world.basia } });
  }
  await inJobOf(ctx, () =>
    runSystemTransition(
      requestWorkflow,
      ctx,
      { recordId: id, transition: "approve", from: "submitted" },
      async () => ({ afterCommit: async () => undefined }),
    ),
  );
  return prisma.auditLog.findMany({
    where: { organizationId: world.orgA, entityId: id },
    select: { userId: true, action: true, channel: true },
  });
}

it("saves the audit row of a job whose user was deleted, without a user", async () => {
  expect(await auditedAfterJobOf({ isDeleted: true })).toEqual([
    { userId: null, action: "workflow.status_changed", channel: "SYSTEM" },
  ]);
  expect(await historyOf(world.orgA)).toMatchObject([{ actorUserId: null }]);
});

it("saves the audit row of a job with its user", async () => {
  expect(await auditedAfterJobOf({ isDeleted: false })).toEqual([
    {
      userId: world.basia,
      action: "workflow.status_changed",
      channel: "SYSTEM",
    },
  ]);
  expect(await historyOf(world.orgA)).toMatchObject([
    { actorUserId: world.basia },
  ]);
});
