import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { prisma } from "@/shared/lib/prisma";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import {
  contextOf,
  createRequest,
  createWorld,
  historyOf,
  inJobOf,
  inRequestOf,
  jobContextOf,
  statusOf,
  type World,
} from "../../__tests__/transition-world-fixture";
import { startWorkflow } from "../../api";
import type { Workflow } from "../../define-workflow";

let world: World;

beforeEach(async () => {
  world = await createWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function start(
  recordId: string,
  {
    actor = contextOf(world.anna, world.orgA),
    workflow = requestWorkflow,
  }: { actor?: ReturnType<typeof contextOf>; workflow?: Workflow } = {},
) {
  return inRequestOf(actor, () =>
    prisma.$transaction((tx) => startWorkflow(tx, workflow, actor, recordId)),
  );
}

describe("startWorkflow", () => {
  it("writes the first row of a new record", async () => {
    const draft = await createRequest(world.orgA, world.basia, "draft");

    await start(draft.id);

    expect(await historyOf(world.orgA)).toEqual([
      {
        id: expect.any(String),
        workflow: "requests.request",
        recordId: draft.id,
        transition: null,
        fromStatus: null,
        toStatus: "draft",
        reason: null,
        source: "user",
        actorUserId: world.anna,
        serviceMode: false,
        impersonatedBy: null,
      },
    ]);
    expect(await statusOf(draft)).toBe("draft");
  });

  it("goes with the record when the transaction rolls back", async () => {
    const draft = await createRequest(world.orgA, world.basia, "draft");
    const anna = contextOf(world.anna, world.orgA);

    await expect(
      inRequestOf(anna, () =>
        prisma.$transaction(async (tx) => {
          await startWorkflow(tx, requestWorkflow, anna, draft.id);
          throw new Error("the import failed");
        }),
      ),
    ).rejects.toThrow("the import failed");

    expect(await historyOf(world.orgA)).toEqual([]);
  });

  it("takes the status of an imported record and does not change it", async () => {
    const imported = await createRequest(world.orgA, world.basia, "approved");

    await start(imported.id);

    expect(await historyOf(world.orgA)).toMatchObject([
      { recordId: imported.id, fromStatus: null, toStatus: "approved" },
    ]);
    expect(await statusOf(imported)).toBe("approved");
  });

  it("takes a retired status of an imported record", async () => {
    const imported = await createRequest(world.orgA, world.basia, "old");

    await start(imported.id, {
      workflow: {
        ...requestWorkflow,
        statuses: {
          ...requestWorkflow.statuses,
          old: { labelKey: "status-old", badge: "outline", retired: true },
        },
      },
    });

    expect(await historyOf(world.orgA)).toMatchObject([{ toStatus: "old" }]);
  });

  it.each(["archived", "constructor"])(
    "throws for the status %s, which is not declared",
    async (status) => {
      const imported = await createRequest(world.orgA, world.basia, status);

      await expect(start(imported.id)).rejects.toThrow(status);
      expect(await historyOf(world.orgA)).toEqual([]);
    },
  );

  it("does not find a record of another organization", async () => {
    const foreign = await createRequest(world.orgB, world.celina, "draft");

    await expect(start(foreign.id)).rejects.toMatchObject({
      name: "DomainError",
      code: "workflows.record-not-found",
    });
    expect(await historyOf(world.orgA)).toEqual([]);
    expect(await historyOf(world.orgB)).toEqual([]);
  });

  it("stores the service mode and the support person", async () => {
    const draft = await createRequest(world.orgA, world.basia, "draft");

    await start(draft.id, {
      actor: contextOf(world.anna, world.orgA, {
        serviceMode: true,
        impersonatedBy: world.support,
      }),
    });

    expect(await historyOf(world.orgA)).toMatchObject([
      { source: "user", serviceMode: true, impersonatedBy: world.support },
    ]);
  });

  it("marks a record that a job created", async () => {
    const draft = await createRequest(world.orgA, world.basia, "draft");
    const ctx = jobContextOf(world.orgA, { actorUserId: world.basia });

    await inJobOf(ctx, () =>
      prisma.$transaction((tx) =>
        startWorkflow(tx, requestWorkflow, ctx, draft.id),
      ),
    );

    expect(await historyOf(world.orgA)).toMatchObject([
      {
        source: "system",
        actorUserId: world.basia,
        serviceMode: false,
        impersonatedBy: null,
      },
    ]);
  });
});
