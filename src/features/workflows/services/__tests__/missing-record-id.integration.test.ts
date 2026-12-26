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
  inRequestOf,
  statusOf,
  type RequestRow,
  type Tx,
  type World,
} from "../../__tests__/transition-world-fixture";
import { applyTransition, deleteStatusHistory, startWorkflow } from "../../api";

let world: World;
let requests: RequestRow[];

beforeEach(async () => {
  world = await createWorld();
  requests = [
    await createRequest(world.orgA, world.basia, "submitted"),
    await createRequest(world.orgA, world.basia, "submitted"),
    await createRequest(world.orgB, world.celina, "submitted"),
  ];
  await prisma.statusChange.createMany({
    data: requests.map(({ id, organizationId }) => ({
      organizationId,
      recordId: id,
      workflow: "requests.request",
      toStatus: "submitted",
    })),
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

type Context = ReturnType<typeof contextOf>;

const calls: [
  string,
  (tx: Tx, context: Context, recordId: string) => Promise<unknown>,
][] = [
  [
    "applyTransition",
    (tx, context, recordId) =>
      applyTransition(tx, requestWorkflow, context, {
        recordId,
        transition: "approve",
        from: "submitted",
      }),
  ],
  [
    "startWorkflow",
    (tx, context, recordId) =>
      startWorkflow(tx, requestWorkflow, context, recordId),
  ],
  [
    "deleteStatusHistory",
    (tx, context, recordId) =>
      deleteStatusHistory(tx, requestWorkflow, context, recordId),
  ],
];

// WHY: the refusal is caught inside the transaction, so a change made before it is committed.
function refusedAndCommitted(
  call: (tx: Tx, context: Context, recordId: string) => Promise<unknown>,
  recordId: string,
): Promise<unknown> {
  const context = contextOf(world.anna, world.orgA);
  return inRequestOf(context, () =>
    prisma.$transaction((tx) =>
      call(tx, context, recordId).then(
        () => "not refused",
        (error: unknown) => error,
      ),
    ),
  );
}

describe.each(calls)("%s", (_name, call) => {
  it.each([
    ["missing", undefined as unknown as string],
    ["empty", ""],
    ["not a UUID", "42"],
  ])(
    "finds no record and changes nothing when the id is %s",
    async (_problem, recordId) => {
      const refused = await refusedAndCommitted(call, recordId);

      expect(await Promise.all(requests.map(statusOf))).toEqual([
        "submitted",
        "submitted",
        "submitted",
      ]);
      expect(await historyOf(world.orgA)).toHaveLength(2);
      expect(await historyOf(world.orgB)).toHaveLength(1);
      expect(refused).toMatchObject({
        name: "DomainError",
        code: "workflows.record-not-found",
      });
    },
  );
});
