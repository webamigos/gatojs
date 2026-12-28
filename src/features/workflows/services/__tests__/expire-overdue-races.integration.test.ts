import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => {
  const { waitingConfig } =
    await import("../../__tests__/waiting-access-fixture");
  return {
    default: { ...waitingConfig, security: { requestTenantGuard: "error" } },
  };
});
vi.mock("@/server-registry.generated", async () =>
  (await import("../../__tests__/expiry-registry-fixture")).expiryRegistry(),
);
vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("../../__tests__/waiting-access-fixture");
  return { modules: waitingModules };
});
vi.mock("next-intl/server", () => {
  throw new Error("the worker has no next-intl/server");
});

import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import { withExpiry } from "../../__tests__/expiring-workflow-fixture";
import {
  expiringInvoices,
  orderedId,
  runExpiry,
  statusesIn,
} from "../../__tests__/expiry-world-fixture";
import {
  approvalOf,
  changeInvoice,
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  endOpenTransactions,
  historyOf,
  holdTransaction,
  inRequestOf,
  untilWaiting,
  type RequestRow,
} from "../../__tests__/transition-world-fixture";
import { registerOnly } from "../../__tests__/waiting-registry-fixture";
import { seedRecord } from "../../__tests__/waiting-rows-fixture";
import { applyTransition } from "../../api";

const MARCH_1 = "2027-03-01T10:00:00.000Z";
const APRIL_1 = "2027-03-31T22:20:00.000Z";

let world: InvoiceWorld;
let logs: LogCapture;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(MARCH_1) });
  probe.reset();
  registerOnly({ invoices: [expiringInvoices()] });
  world = await createInvoiceWorld();
  logs = captureLogs();
});

afterEach(async () => {
  await endOpenTransactions();
  logs.restore();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function run() {
  return runExpiry({ organizationId: world.orgA, at: APRIL_1 });
}

function seed(index: number, amount: string): Promise<RequestRow> {
  return seedRecord(world.anna, {
    id: orderedId(index),
    amount,
    since: MARCH_1,
  });
}

function problems() {
  return logs.records.filter(({ attributes }) =>
    ["WORKFLOW_EXPIRE_FAILED", "WORKFLOW_EXPIRE_REFUSED"].includes(
      String(attributes?.code),
    ),
  );
}

describe("a record that changes after the search", () => {
  it.each<[string, (second: RequestRow) => Promise<unknown>, object]>([
    [
      "is withdrawn and submitted again",
      async (second) => {
        await changeInvoice(second, { status: "draft", createdAt: new Date() });
        await changeInvoice(second, {
          status: "submitted",
          createdAt: new Date(),
        });
      },
      { "1": "expired", "2": "submitted" },
    ],
    [
      "gets a new period from the start of the first day that is not overdue",
      (second) =>
        changeInvoice(second, {
          createdAt: new Date("2027-03-01T23:00:00.000Z"),
        }),
      { "1": "expired", "2": "submitted" },
    ],
    [
      "is withdrawn",
      (second) => changeInvoice(second, { status: "draft" }),
      { "1": "expired", "2": "draft" },
    ],
    [
      "is approved by a person",
      (second) => changeInvoice(second, { status: "approved" }),
      { "1": "expired", "2": "approved" },
    ],
    [
      "is deleted",
      ({ id, organizationId }) =>
        prisma.invitation.deleteMany({ where: { id, organizationId } }),
      { "1": "expired" },
    ],
  ])(
    "is left alone when it %s, and this is neither an error nor a refusal",
    async (_name, change, statuses) => {
      await seed(1, "1");
      const second = await seed(2, "2");
      probe.onEvent = async () => {
        await change(second);
      };

      expect(await run()).toEqual({ expired: 1, refused: 0 });

      expect(await statusesIn(world.orgA)).toEqual(statuses);
      expect(await historyOf(world.orgA)).toMatchObject([
        { recordId: orderedId(1) },
      ]);
      expect(probe.events).toHaveLength(1);
      expect(problems()).toEqual([]);
    },
  );

  it.each([
    ["stays when the new period is saved first", "commit", 0, "submitted"],
    ["expires when the new period is not saved", "rollBack", 1, "expired"],
  ] as const)("%s", async (_name, end, expired, status) => {
    const { id, organizationId } = await seed(1, "1");
    const restart = await holdTransaction((tx) =>
      tx.invitation.updateMany({
        where: { id, organizationId },
        data: { createdAt: new Date(APRIL_1) },
      }),
    );
    const started = run();
    await restart.untilItWaits(started);
    await restart[end]();

    expect(await started).toEqual({ expired, refused: 0 });
    expect(await statusesIn(world.orgA)).toEqual({ "1": status });
    expect(problems()).toEqual([]);
  });

  it.each([
    [
      "stays approved when the last approval is saved first",
      "commit",
      0,
      "approve",
      "approved",
    ],
    [
      "expires when the last approval is not saved",
      "rollBack",
      1,
      "expire",
      "expired",
    ],
  ] as const)("%s", async (_name, end, expired, transition, status) => {
    const workflow = withExpiry();
    const small = await seed(1, "500");
    const input = await approvalOf(small, workflow);
    const approval = await holdTransaction((tx) =>
      inRequestOf(world.head, () =>
        applyTransition(tx, workflow, world.head, input),
      ),
    );
    const started = run();
    await approval.untilItWaits(started);
    await approval[end]();

    expect(await started).toEqual({ expired, refused: 0 });
    expect(await statusesIn(world.orgA)).toEqual({ "500": status });
    expect(await historyOf(world.orgA)).toMatchObject([{ transition }]);
    expect(problems()).toEqual([]);
  });
});

describe("two runs at the same time", () => {
  it("make one change, one event and one audit row, and both complete", async () => {
    const { id, organizationId } = await seed(1, "1");
    const row = await holdTransaction((tx) =>
      tx.invitation.updateMany({
        where: { id, organizationId },
        data: { email: "locked@example.com" },
      }),
    );
    const first = run();
    await untilWaiting(1, first);
    const second = run();
    await untilWaiting(2, Promise.race([first, second]));
    await row.commit();

    const results = await Promise.all([first, second]);

    expect(
      results.toSorted((one, other) => one.expired - other.expired),
    ).toEqual([
      { expired: 0, refused: 0 },
      { expired: 1, refused: 0 },
    ]);
    expect(await statusesIn(world.orgA)).toEqual({ "1": "expired" });
    expect(await historyOf(world.orgA)).toHaveLength(1);
    expect(probe.events).toHaveLength(1);
    expect(probe.audits).toHaveLength(1);
    expect(problems()).toEqual([]);
  });
});
