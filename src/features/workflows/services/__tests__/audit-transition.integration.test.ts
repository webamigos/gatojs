import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { requestsRegistry } =
    await import("../../__tests__/requests-module-fixture");
  return requestsRegistry();
});

import { prisma } from "@/shared/lib/prisma";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  contextOf,
  createRequest,
  createWorld,
  inJobOf,
  inRequestOf,
  jobContextOf,
  type RequestRow,
  type World,
} from "../../__tests__/transition-world-fixture";
import { applyTransition, auditTransition } from "../../api";

let world: World;
let draft: RequestRow;

beforeEach(async () => {
  probe.reset();
  world = await createWorld();
  draft = await createRequest(world.orgA, world.anna, "draft");
});

afterAll(async () => {
  await prisma.$disconnect();
});

const cancel = () => ({
  recordId: draft.id,
  transition: "cancel",
  from: "draft",
  reason: "Duplicate",
});

describe("auditTransition after a transaction of the project", () => {
  it("writes the row that runTransition writes, without the reason", async () => {
    const anna = contextOf(world.anna, world.orgA, {
      serviceMode: true,
      impersonatedBy: world.support,
    });

    await inRequestOf(anna, async () => {
      const change = await prisma.$transaction((tx) =>
        applyTransition(tx, requestWorkflow, anna, cancel()),
      );
      expect(probe.audits).toEqual([]);
      await auditTransition(requestWorkflow, anna, change);
    });

    expect(probe.audits).toEqual([
      {
        organizationId: world.orgA,
        actorUserId: world.anna,
        serviceMode: true,
        impersonatedBy: world.support,
        action: "workflow.status_changed",
        entityType: "requests.request",
        entityId: draft.id,
        oldData: { status: "draft" },
        newData: { status: "cancelled", transition: "cancel" },
      },
    ]);
  });

  it.each([
    ["the user of a job", false],
    ["no user when the account was deleted", true],
  ])("names %s", async (_who, isDeleted) => {
    const ctx = jobContextOf(world.orgA, { actorUserId: world.basia });
    if (isDeleted) {
      await prisma.user.delete({ where: { id: world.basia } });
    }

    await inJobOf(ctx, async () => {
      const change = await prisma.$transaction((tx) =>
        applyTransition(tx, requestWorkflow, ctx, cancel()),
      );
      await auditTransition(requestWorkflow, ctx, change);
    });

    expect(probe.audits).toHaveLength(1);
    expect(probe.audits[0]).toMatchObject({
      organizationId: world.orgA,
      actorUserId: isDeleted ? null : world.basia,
      channel: "SYSTEM",
      action: "workflow.status_changed",
      entityType: "requests.request",
      entityId: draft.id,
      oldData: { status: "draft" },
      newData: { status: "cancelled", transition: "cancel" },
    });
  });
});
