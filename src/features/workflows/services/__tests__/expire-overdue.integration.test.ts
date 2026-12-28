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
import {
  withAutomatic,
  withExpiry,
  withOrderExpiry,
} from "../../__tests__/expiring-workflow-fixture";
import {
  countIn,
  expiringInvoices,
  orderedId,
  runExpiry,
  statusesIn,
} from "../../__tests__/expiry-world-fixture";
import {
  changeInvoice,
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { orderWorkflow } from "../../__tests__/order-workflow-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import { historyOf } from "../../__tests__/transition-world-fixture";
import { orders, registerOnly } from "../../__tests__/waiting-registry-fixture";
import { seedMany, seedRecord } from "../../__tests__/waiting-rows-fixture";

const MARCH_1 = "2027-03-01T10:00:00.000Z";
const LAST_DAY_EVENING = "2027-03-31T16:20:00.000Z";
const APRIL_1 = "2027-03-31T22:20:00.000Z";

let world: InvoiceWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(MARCH_1) });
  probe.reset();
  registerOnly({ invoices: [expiringInvoices()] });
  world = await createInvoiceWorld();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function run(
  at: string,
  options: { timezone?: string; enqueuedAt?: string } = {},
) {
  return runExpiry({ organizationId: world.orgA, at, ...options });
}

function submit(amount: string, since = MARCH_1, status = "submitted") {
  return seedRecord(world.anna, { amount, since, status });
}

describe("the day on which a record expires", () => {
  it("is 1 April for 30 days from 1 March, at any hour of 1 March", async () => {
    await submit("1", "2027-02-28T23:00:00.000Z");
    await submit("2", "2027-03-01T22:59:59.999Z");
    await submit("3", "2027-03-01T23:00:00.000Z");

    expect(await run(LAST_DAY_EVENING)).toEqual({ expired: 0, refused: 0 });
    expect(await statusesIn(world.orgA)).toEqual({
      "1": "submitted",
      "2": "submitted",
      "3": "submitted",
    });

    expect(await run(APRIL_1)).toEqual({ expired: 2, refused: 0 });
    expect(await statusesIn(world.orgA)).toEqual({
      "1": "expired",
      "2": "expired",
      "3": "submitted",
    });
  });

  it.each([
    [
      "late in the evening in New York, with a clock change in between",
      "America/New_York",
      30,
      "2027-03-02T04:30:00.000Z",
      "2027-04-01T03:59:00.000Z",
      "2027-04-01T04:20:00.000Z",
    ],
    [
      "on the day before New York changes the clock",
      "America/New_York",
      1,
      "2027-03-14T04:30:00.000Z",
      "2027-03-15T03:59:00.000Z",
      "2027-03-15T04:20:00.000Z",
    ],
    [
      "on the day before Warsaw changes the clock",
      "Europe/Warsaw",
      1,
      "2027-03-27T22:30:00.000Z",
      "2027-03-28T21:59:00.000Z",
      "2027-03-28T22:20:00.000Z",
    ],
    [
      "early on 1 March at +14, which is 28 February in UTC",
      "Pacific/Kiritimati",
      30,
      "2027-02-28T10:30:00.000Z",
      "2027-03-31T09:59:00.000Z",
      "2027-03-31T10:20:00.000Z",
    ],
  ])(
    "is counted in the days of the organization: %s",
    async (_name, timezone, afterDays, since, tooEarly, due) => {
      registerOnly({ invoices: [expiringInvoices(withExpiry({ afterDays }))] });
      await submit("1", since);

      expect(await run(tooEarly, { timezone })).toEqual({
        expired: 0,
        refused: 0,
      });
      expect(await run(due, { timezone })).toEqual({ expired: 1, refused: 0 });
    },
  );

  it("follows a changed number of days, for old records too", async () => {
    await submit("1");
    expect(await run("2027-03-15T23:20:00.000Z")).toEqual({
      expired: 0,
      refused: 0,
    });

    registerOnly({
      invoices: [expiringInvoices(withExpiry({ afterDays: 14 }))],
    });

    expect(await run("2027-03-15T22:59:00.000Z")).toEqual({
      expired: 0,
      refused: 0,
    });
    expect(await run("2027-03-15T23:20:00.000Z")).toEqual({
      expired: 1,
      refused: 0,
    });
  });

  it("never comes when the days are removed from the definition", async () => {
    await submit("1");
    registerOnly({
      invoices: [expiringInvoices(withExpiry({ afterDays: undefined }))],
    });

    expect(await run("2028-01-01T00:20:00.000Z")).toEqual({
      expired: 0,
      refused: 0,
    });
    expect(await statusesIn(world.orgA)).toEqual({ "1": "submitted" });
  });

  it("is made up for after a week without a worker, by the time of the run", async () => {
    await submit("1", "2027-03-01T10:00:00.000Z");
    await submit("2", "2027-03-05T10:00:00.000Z");
    await submit("3", "2027-03-10T22:59:59.999Z");
    await submit("4", "2027-03-10T23:00:00.000Z");

    expect(
      await run("2027-04-10T10:20:00.000Z", {
        enqueuedAt: "2027-04-01T10:20:00.000Z",
      }),
    ).toEqual({ expired: 3, refused: 0 });
    expect(await statusesIn(world.orgA)).toEqual({
      "1": "expired",
      "2": "expired",
      "3": "expired",
      "4": "submitted",
    });
  });

  it("never comes for a record without the date", async () => {
    registerOnly({
      invoices: [expiringInvoices({ ...withExpiry(), since: "expiresAt" })],
    });
    await submit("1");
    const dated = await submit("2");
    await changeInvoice(dated, { expiresAt: new Date(MARCH_1) });

    expect(await run(APRIL_1)).toEqual({ expired: 1, refused: 0 });
    expect(await statusesIn(world.orgA)).toEqual({
      "1": "submitted",
      "2": "expired",
    });
  });
});

describe("the trace of an expired record", () => {
  it("is one history row, one event and one audit row, all without a person", async () => {
    const { id } = await submit("1");

    await run(APRIL_1);

    const history = await historyOf(world.orgA);
    expect(history).toEqual([
      {
        id: expect.any(String),
        workflow: "invoices.invoice",
        recordId: id,
        transition: "expire",
        fromStatus: "submitted",
        toStatus: "expired",
        reason: null,
        source: "system",
        actorUserId: null,
        serviceMode: false,
        impersonatedBy: null,
      },
    ]);
    expect(probe.events).toHaveLength(1);
    expect(probe.events[0]).toMatchObject({
      name: "invoices.invoice-transitioned",
      organizationId: world.orgA,
      actorUserId: null,
      serviceMode: false,
      payload: {
        workflow: "invoices.invoice",
        recordId: id,
        statusChangeId: history[0]?.id,
        transition: "expire",
        from: "submitted",
        to: "expired",
      },
    });
    expect(probe.jobs).toHaveLength(1);
    expect(probe.audits).toHaveLength(1);
    expect(probe.audits[0]).toMatchObject({
      organizationId: world.orgA,
      actorUserId: null,
      channel: "SYSTEM",
      action: "workflow.status_changed",
      entityType: "invoices.invoice",
      entityId: id,
      oldData: { status: "submitted" },
      newData: { status: "expired", transition: "expire" },
    });
  });

  it("names no person, also when a person started the job by hand", async () => {
    await submit("1");

    await runExpiry({
      organizationId: world.orgA,
      at: APRIL_1,
      actorUserId: world.ola.userId,
    });

    expect(await historyOf(world.orgA)).toMatchObject([
      { transition: "expire", source: "system", actorUserId: null },
    ]);
    expect(probe.audits).toMatchObject([
      { action: "workflow.status_changed", channel: "SYSTEM" },
    ]);
    expect(probe.audits[0]?.actorUserId).toBeNull();
    expect(probe.events).toMatchObject([{ actorUserId: null }]);
  });

  it("does not grow with the next run", async () => {
    await submit("1");
    await run(APRIL_1);

    expect(await run("2027-04-01T04:20:00.000Z")).toEqual({
      expired: 0,
      refused: 0,
    });
    expect(await historyOf(world.orgA)).toHaveLength(1);
    expect(probe.events).toHaveLength(1);
  });

  it("does not exist when the event cannot be saved with the change", async () => {
    await submit("1");
    probe.queueIsDown = true;

    await expect(run(APRIL_1)).rejects.toThrow();

    expect(await statusesIn(world.orgA)).toEqual({ "1": "submitted" });
    expect(await historyOf(world.orgA)).toEqual([]);
    expect(probe.audits).toEqual([]);
    expect(probe.events).toEqual([]);

    probe.queueIsDown = false;
    expect(await run(APRIL_1)).toEqual({ expired: 1, refused: 0 });
  });
});

describe("the records that a run takes", () => {
  it("are those of every workflow, each with its own event, also when a member cannot open the module", async () => {
    registerOnly({
      invoices: [expiringInvoices()],
      requests: [orders({ workflow: withOrderExpiry() })],
    });
    const invoice = await submit("1");
    const order = await submit("2", MARCH_1, "open");

    expect(await run(APRIL_1)).toEqual({ expired: 2, refused: 0 });

    expect(await statusesIn(world.orgA)).toEqual({
      "1": "expired",
      "2": "closed",
    });
    const eventOf = Object.fromEntries(
      probe.events.map(({ name, payload }) => [
        (payload as { recordId: string }).recordId,
        name,
      ]),
    );
    expect(eventOf).toEqual({
      [invoice.id]: "invoices.invoice-transitioned",
      [order.id]: "requests.request-transitioned",
    });
  });

  it("are in any status that the transition starts from, and in no other", async () => {
    registerOnly({
      invoices: [
        expiringInvoices(withExpiry({ from: ["submitted", "approved"] })),
      ],
    });
    await submit("1", MARCH_1, "submitted");
    await submit("2", MARCH_1, "approved");
    await submit("3", MARCH_1, "rejected");
    await submit("4", MARCH_1, "draft");

    expect(await run(APRIL_1)).toEqual({ expired: 2, refused: 0 });
    expect(await statusesIn(world.orgA)).toEqual({
      "1": "expired",
      "2": "expired",
      "3": "rejected",
      "4": "draft",
    });
    expect(await historyOf(world.orgA)).toMatchObject([
      { toStatus: "expired" },
      { toStatus: "expired" },
    ]);
  });

  it("belong to the organization of the job", async () => {
    await submit("1");
    await seedRecord(world.neighbour, { amount: "2", since: MARCH_1 });

    expect(await run(APRIL_1)).toEqual({ expired: 1, refused: 0 });
    expect(await statusesIn(world.orgB)).toEqual({ "2": "submitted" });
    expect(await historyOf(world.orgB)).toEqual([]);

    expect(
      await runExpiry({ organizationId: world.orgB, at: APRIL_1 }),
    ).toEqual({ expired: 1, refused: 0 });
    expect(await statusesIn(world.orgB)).toEqual({ "2": "expired" });
    expect(probe.events.map(({ organizationId }) => organizationId)).toEqual([
      world.orgA,
      world.orgB,
    ]);
  });

  it("are not those of a module that is not in the project", async () => {
    registerOnly({
      removed: [
        orders({
          workflow: {
            ...withOrderExpiry(),
            key: "removed.order",
            module: "removed",
          },
        }),
      ],
    });
    await submit("1", MARCH_1, "open");

    expect(await run(APRIL_1)).toEqual({ expired: 0, refused: 0 });
    expect(await statusesIn(world.orgA)).toEqual({ "1": "open" });
  });

  it("are not those of a workflow without an automatic transition", async () => {
    registerOnly({ requests: [orders({ workflow: orderWorkflow })] });
    await submit("1", MARCH_1, "open");

    expect(await run(APRIL_1)).toEqual({ expired: 0, refused: 0 });
  });

  it("match where, which is asked with nobody as the person", async () => {
    registerOnly({
      invoices: [
        expiringInvoices(withExpiry(), {
          where: ({ userId }) => ({
            email: userId === null ? "ours@example.com" : "none@example.com",
          }),
        }),
      ],
    });
    await seedRecord(world.anna, {
      amount: "1",
      since: MARCH_1,
      email: "ours@example.com",
    });
    await submit("2");

    expect(await run(APRIL_1)).toEqual({ expired: 1, refused: 0 });
    expect(await statusesIn(world.orgA)).toEqual({
      "1": "expired",
      "2": "submitted",
    });
  });

  it("match where also when it names the date and the status itself", async () => {
    registerOnly({
      invoices: [
        expiringInvoices(withExpiry(), {
          where: () => ({
            createdAt: { gte: new Date("2027-02-01T00:00:00.000Z") },
            status: { not: "draft" },
          }),
        }),
      ],
    });
    await submit("1", "2027-01-15T10:00:00.000Z");
    await submit("2", "2027-02-15T10:00:00.000Z");
    await submit("3", "2027-03-20T10:00:00.000Z");
    await submit("4", "2027-02-15T10:00:00.000Z", "rejected");

    expect(await run(APRIL_1)).toEqual({ expired: 1, refused: 0 });
    expect(await statusesIn(world.orgA)).toEqual({
      "1": "submitted",
      "2": "expired",
      "3": "submitted",
      "4": "rejected",
    });
  });

  it("can be more than two pages of one moment", async () => {
    await seedMany(world.anna, 250, (index) => ({
      id: orderedId(index),
      amount: "1",
      since: MARCH_1,
    }));

    expect(await run(APRIL_1)).toEqual({ expired: 250, refused: 0 });
    expect(await countIn(world.orgA, "expired")).toBe(250);
    expect(probe.events).toHaveLength(250);
  });

  it("are all found on every page when they were saved against the order of their ids", async () => {
    await seedMany(world.anna, 150, (index) => ({
      id: orderedId(150 - index),
      amount: "1",
      since: MARCH_1,
    }));

    expect(await run(APRIL_1)).toEqual({ expired: 150, refused: 0 });
    expect(await countIn(world.orgA, "submitted")).toBe(0);
  });
});

describe("two automatic transitions from one status", () => {
  async function transitionAt(at: string): Promise<(string | null)[]> {
    await submit("1");
    expect(await run(at)).toEqual({ expired: 1, refused: 0 });
    return (await historyOf(world.orgA)).map(({ transition }) => transition);
  }

  it.each([
    ["both are overdue", APRIL_1],
    ["only the shorter one is overdue", "2027-03-20T10:20:00.000Z"],
  ])("use the shorter one when %s", async (_name, at) => {
    registerOnly({
      invoices: [
        expiringInvoices(
          withAutomatic({
            expire: { afterDays: 30 },
            escalate: { afterDays: 14, to: "escalated" },
          }),
        ),
      ],
    });

    expect(await transitionAt(at)).toEqual(["escalate"]);
  });

  it.each([
    [
      "expire",
      { expire: {}, escalate: { to: "escalated" } } as Record<string, object>,
    ],
    ["escalate", { escalate: { to: "escalated" }, expire: {} }],
  ])(
    "use the first one of the definition when the days are equal: %s",
    async (first, transitions) => {
      registerOnly({
        invoices: [expiringInvoices(withAutomatic(transitions))],
      });

      expect(await transitionAt(APRIL_1)).toEqual([first]);
    },
  );

  it("are compared for each status on its own", async () => {
    registerOnly({
      invoices: [
        expiringInvoices(
          withAutomatic({
            expire: { from: ["submitted", "approved"], afterDays: 30 },
            escalate: { from: ["approved"], afterDays: 14, to: "escalated" },
          }),
        ),
      ],
    });
    await submit("1", MARCH_1, "submitted");
    await submit("2", MARCH_1, "approved");

    expect(await run(APRIL_1)).toEqual({ expired: 2, refused: 0 });
    expect(await statusesIn(world.orgA)).toEqual({
      "1": "expired",
      "2": "escalated",
    });
  });

  it("do not give a record that the shorter one refused to the longer one in the same run", async () => {
    registerOnly({
      invoices: [
        expiringInvoices(
          withAutomatic({
            expire: { afterDays: 30 },
            escalate: {
              afterDays: 14,
              to: "escalated",
              refuse: () => "invoices.kept",
            },
          }),
        ),
      ],
    });
    await submit("1");

    expect(await run(APRIL_1)).toEqual({ expired: 0, refused: 1 });
    expect(await statusesIn(world.orgA)).toEqual({ "1": "submitted" });
  });
});

describe("a status that a record enters automatically", () => {
  it("has its own full period, so a record makes one step in a run", async () => {
    registerOnly({
      invoices: [
        expiringInvoices(
          withAutomatic({
            escalate: { afterDays: 30, to: "escalated" },
            expire: { from: ["escalated"], afterDays: 14 },
          }),
        ),
      ],
    });
    await submit("1");

    expect(await run(APRIL_1)).toEqual({ expired: 1, refused: 0 });
    expect(await statusesIn(world.orgA)).toEqual({ "1": "escalated" });
    expect(await run("2027-04-15T16:20:00.000Z")).toEqual({
      expired: 0,
      refused: 0,
    });
    expect(await run("2027-04-15T22:20:00.000Z")).toEqual({
      expired: 1,
      refused: 0,
    });
    expect(await statusesIn(world.orgA)).toEqual({ "1": "expired" });
  });
});
