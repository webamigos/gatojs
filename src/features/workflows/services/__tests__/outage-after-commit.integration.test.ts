import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const outage = vi.hoisted(() => ({ startsAfterCommit: false, isOn: false }));

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { requestsRegistry } =
    await import("../../__tests__/requests-module-fixture");
  return requestsRegistry();
});
vi.mock("@/shared/lib/prisma", async (importOriginal) => {
  const original = await importOriginal<{ prisma: object }>();
  const prisma = new Proxy(original.prisma, {
    get(client, name) {
      if (outage.isOn) {
        throw new Error("the database is down");
      }
      const value: unknown = Reflect.get(client, name);
      if (name !== "$transaction" || typeof value !== "function") {
        return value;
      }
      return async (...args: unknown[]) => {
        const result: unknown = await value.apply(client, args);
        outage.isOn = outage.startsAfterCommit;
        return result;
      };
    },
  });
  return { ...original, prisma };
});

import { prisma } from "@/shared/lib/prisma";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  contextOf,
  createRequest,
  createWorld,
  historyOf,
  inJobOf,
  inRequestOf,
  jobContextOf,
  statusOf,
  type RequestRow,
  type World,
} from "../../__tests__/transition-world-fixture";
import { runSystemTransition, runTransition } from "../../api";

let world: World;
let submitted: RequestRow;

beforeEach(async () => {
  probe.reset();
  world = await createWorld();
  submitted = await createRequest(world.orgA, world.celina, "submitted");
});

afterEach(() => {
  outage.startsAfterCommit = false;
  outage.isOn = false;
});

afterAll(async () => {
  await prisma.$disconnect();
});

function announcement() {
  const afterCommit = vi.fn(async () => undefined);
  const announce = vi.fn<
    (
      tx: unknown,
      change: unknown,
    ) => Promise<{ afterCommit: typeof afterCommit }>
  >(async () => ({ afterCommit }));
  return { afterCommit, announce };
}

const approve = () => ({
  recordId: submitted.id,
  transition: "approve",
  from: "submitted",
});

function expectedChange(statusChangeId: string | undefined) {
  return {
    workflow: "requests.sample",
    recordId: submitted.id,
    statusChangeId,
    transition: "approve",
    from: "submitted",
    to: "approved",
  };
}

describe("a database that fails right after the commit", () => {
  it.each([
    ["the user of the job", false],
    ["nobody when the account was deleted", true],
  ])(
    "does not stop a system transition, and the audit row names %s",
    async (_who, isDeleted) => {
      const { announce, afterCommit } = announcement();
      if (isDeleted) {
        await prisma.user.delete({ where: { id: world.basia } });
      }
      const ctx = jobContextOf(world.orgA, { actorUserId: world.basia });
      outage.startsAfterCommit = true;

      const result = await inJobOf(ctx, () =>
        runSystemTransition(requestWorkflow, ctx, approve(), announce),
      );

      expect(outage.isOn).toBe(true);
      outage.isOn = false;
      expect(afterCommit).toHaveBeenCalledTimes(1);
      const history = await historyOf(world.orgA);
      expect(history).toHaveLength(1);
      expect(await statusOf(submitted)).toBe("approved");
      expect(result).toStrictEqual(expectedChange(history[0]?.id));
      expect(announce.mock.calls.map(([, change]) => change)).toStrictEqual([
        expectedChange(history[0]?.id),
      ]);
      expect(probe.audits).toHaveLength(1);
      expect(probe.audits[0]).toMatchObject({
        organizationId: world.orgA,
        actorUserId: isDeleted ? null : world.basia,
        serviceMode: false,
        channel: "SYSTEM",
        action: "workflow.status_changed",
        entityType: "requests.sample",
        entityId: submitted.id,
        oldData: { status: "submitted" },
        newData: { status: "approved", transition: "approve" },
      });
    },
  );

  it("does not stop the transition of a person", async () => {
    const { announce, afterCommit } = announcement();
    const anna = contextOf(world.anna, world.orgA);
    outage.startsAfterCommit = true;

    const result = await inRequestOf(anna, () =>
      runTransition(requestWorkflow, anna, approve(), announce),
    );

    outage.isOn = false;
    const [row] = await historyOf(world.orgA);
    expect(result).toStrictEqual({
      success: true,
      data: expectedChange(row?.id),
    });
    expect(announce.mock.calls.map(([, change]) => change)).toStrictEqual([
      expectedChange(row?.id),
    ]);
    expect(afterCommit).toHaveBeenCalledTimes(1);
    expect(probe.audits).toMatchObject([
      { entityId: submitted.id, actorUserId: world.anna },
    ]);
  });
});
