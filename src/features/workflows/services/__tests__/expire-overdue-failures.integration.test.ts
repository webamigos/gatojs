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

import {
  createJobEnqueuer,
  createJobRegistry,
  JobFailure,
} from "@/shared/lib/jobs";
import { isFinalJobError } from "@/shared/lib/jobs/final-error";
import { createMemoryJobRuntime } from "@/shared/lib/jobs/testing";
import { prisma } from "@/shared/lib/prisma";
import { DomainError } from "@/shared/utils/error-handling";
import { captureLogs, type LogCapture } from "@/test/logs";
import type { WorkflowTransition } from "../../define-workflow";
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
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  historyOf,
  jobContextOf,
} from "../../__tests__/transition-world-fixture";
import { orders, registerOnly } from "../../__tests__/waiting-registry-fixture";
import { seedMany, seedRecord } from "../../__tests__/waiting-rows-fixture";
import { applyTransition } from "../../api";

const MARCH_1 = "2027-03-01T10:00:00.000Z";
const APRIL_1 = "2027-03-31T22:20:00.000Z";
const SECRETS = /Kowalski|supplier@|example\.com|FV /;

let world: InvoiceWorld;
let logs: LogCapture;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(MARCH_1) });
  probe.reset();
  registerOnly({ invoices: [expiringInvoices()] });
  world = await createInvoiceWorld();
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function run(signal?: AbortSignal) {
  return runExpiry({ organizationId: world.orgA, at: APRIL_1, signal });
}

function seed(index: number, amount: string, status = "submitted") {
  return seedRecord(world.anna, {
    id: orderedId(index),
    amount,
    since: MARCH_1,
    status,
  });
}

function entriesWith(code: string) {
  return logs.records.filter(({ attributes }) => attributes?.code === code);
}

async function rejectionOf(started: Promise<unknown>): Promise<unknown> {
  const outcome = await started.then(
    () => ({ rejected: false, error: undefined }),
    (error: unknown) => ({ rejected: true, error }),
  );
  expect(outcome.rejected).toBe(true);
  return outcome.error;
}

describe("records that refuse to expire", () => {
  it("stay, are asked once, and do not stop the ones after them on any page", async () => {
    const asked: string[] = [];
    registerOnly({
      invoices: [
        expiringInvoices(
          withExpiry({
            refuse: ({ id, role }) => {
              if (role !== "kept") {
                return null;
              }
              asked.push(id);
              return "invoices.kept";
            },
          }),
        ),
      ],
    });
    await seedMany(world.anna, 250, (index) => ({
      id: orderedId(index),
      amount: index < 120 ? "kept" : "1",
      since: MARCH_1,
    }));

    expect(await run()).toEqual({ expired: 130, refused: 120 });

    expect(await countIn(world.orgA, "expired")).toBe(130);
    expect(await countIn(world.orgA, "submitted")).toBe(120);
    expect(asked).toHaveLength(120);
    expect(new Set(asked).size).toBe(120);
    expect(await historyOf(world.orgA)).toHaveLength(130);
    expect(entriesWith("WORKFLOW_EXPIRE_REFUSED")).toHaveLength(1);
    expect(entriesWith("WORKFLOW_EXPIRE_REFUSED")[0]).toMatchObject({
      level: "info",
      attributes: {
        workflow: "invoices.invoice",
        organizationId: world.orgA,
        refused: 120,
      },
    });
    expect(entriesWith("WORKFLOW_EXPIRE_FAILED")).toEqual([]);
  });

  it("are counted for each workflow in its own log entry, and added up in the result", async () => {
    const refuse = () => "invoices.kept";
    registerOnly({
      invoices: [
        expiringInvoices(
          withExpiry({ from: ["submitted", "approved"], refuse }),
        ),
      ],
      requests: [orders({ workflow: withOrderExpiry({ refuse }) })],
    });
    await seed(1, "1");
    await seed(2, "2", "approved");
    await seed(3, "3", "open");

    expect(await run()).toEqual({ expired: 0, refused: 3 });

    const refusedOf = Object.fromEntries(
      entriesWith("WORKFLOW_EXPIRE_REFUSED").map(({ attributes }) => [
        attributes?.workflow,
        attributes?.refused,
      ]),
    );
    expect(refusedOf).toEqual({ "invoices.invoice": 2, "requests.order": 1 });
    expect(entriesWith("WORKFLOW_EXPIRE_REFUSED")).toHaveLength(2);
  });

  it("can refuse in onTransition too, and nothing of that transition is saved", async () => {
    registerOnly({
      invoices: [
        expiringInvoices(
          withExpiry({
            onTransition: async (tx, { recordId }, { organizationId }) => {
              await tx.invitation.updateMany({
                where: { id: recordId, organizationId },
                data: { email: "written@example.com" },
              });
              if (recordId === orderedId(1)) {
                throw new DomainError("invoices.has-payment", {
                  code: "invoices.has-payment",
                });
              }
            },
          }),
        ),
      ],
    });
    await seed(1, "1");
    await seed(2, "2");

    expect(await run()).toEqual({ expired: 1, refused: 1 });

    expect(
      await prisma.invitation.findMany({
        where: { organizationId: world.orgA },
        select: { role: true, status: true, email: true, createdAt: true },
        orderBy: { role: "asc" },
      }),
    ).toEqual([
      {
        role: "1",
        status: "submitted",
        email: "supplier@example.com",
        createdAt: new Date("2027-03-01T10:00:00.000Z"),
      },
      {
        role: "2",
        status: "expired",
        email: "written@example.com",
        createdAt: new Date("2027-03-31T22:20:00.000Z"),
      },
    ]);
    expect(await historyOf(world.orgA)).toMatchObject([
      { recordId: orderedId(2) },
    ]);
    expect(probe.events).toHaveLength(1);
    expect(entriesWith("WORKFLOW_EXPIRE_REFUSED")).toMatchObject([
      { attributes: { workflow: "invoices.invoice", refused: 1 } },
    ]);
    expect(entriesWith("WORKFLOW_EXPIRE_FAILED")).toEqual([]);
  });

  it("are logged with their distinct codes, sorted, for each workflow", async () => {
    registerOnly({
      invoices: [
        expiringInvoices(
          withExpiry({
            refuse: ({ role }) =>
              role === "locked" ? "invoices.locked" : null,
            onTransition: async () => {
              throw new DomainError("Supplier Kowalski has no owner", {
                code: "invoices.no-owner",
              });
            },
          }),
        ),
      ],
      requests: [
        orders({
          workflow: withOrderExpiry({ refuse: () => "requests.kept" }),
        }),
      ],
    });
    await seed(1, "ownerless");
    await seed(2, "locked");
    await seed(3, "locked");
    await seed(4, "4", "open");

    expect(await run()).toEqual({ expired: 0, refused: 4 });

    const entries = entriesWith("WORKFLOW_EXPIRE_REFUSED");
    expect(entries).toHaveLength(2);
    expect(
      Object.fromEntries(
        entries.map(({ attributes }) => [
          attributes?.workflow,
          { refused: attributes?.refused, codes: attributes?.codes },
        ]),
      ),
    ).toEqual({
      "invoices.invoice": {
        refused: 3,
        codes: '["invoices.locked","invoices.no-owner"]',
      },
      "requests.order": { refused: 1, codes: '["requests.kept"]' },
    });
    expect(JSON.stringify(logs.records)).not.toMatch(SECRETS);
  });

  it.each([
    [
      "was closed before",
      "workflows.status-changed",
      () => seed(9, "9", "closed"),
    ],
    ["does not exist", "workflows.record-not-found", async () => undefined],
  ])(
    "count as refused when another record, which their onTransition moves, %s",
    async (_name, code, prepareOrder) => {
      registerOnly({
        invoices: [
          expiringInvoices(
            withExpiry({
              onTransition: async (tx, { recordId }, { organizationId }) => {
                if (recordId === orderedId(1)) {
                  await applyTransition(
                    tx,
                    withOrderExpiry(),
                    jobContextOf(organizationId),
                    {
                      recordId: orderedId(9),
                      transition: "close",
                      from: "open",
                    },
                  );
                }
              },
            }),
          ),
        ],
      });
      await seed(1, "1");
      await seed(2, "2");
      await prepareOrder();

      expect(await run()).toEqual({ expired: 1, refused: 1 });

      expect(await statusesIn(world.orgA)).toMatchObject({
        "1": "submitted",
        "2": "expired",
      });
      expect(await historyOf(world.orgA)).toMatchObject([
        { recordId: orderedId(2) },
      ]);
      const entries = entriesWith("WORKFLOW_EXPIRE_REFUSED");
      expect(entries).toHaveLength(1);
      expect(entries[0]?.attributes).toMatchObject({
        workflow: "invoices.invoice",
        refused: 1,
        codes: `["${code}"]`,
      });
      expect(entriesWith("WORKFLOW_EXPIRE_FAILED")).toEqual([]);
    },
  );

  it("are logged without the message when the error has no code", async () => {
    registerOnly({
      invoices: [
        expiringInvoices(
          withExpiry({
            onTransition: async () => {
              throw new DomainError("Supplier Kowalski has no owner");
            },
          }),
        ),
      ],
    });
    await seed(1, "1");

    expect(await run()).toEqual({ expired: 0, refused: 1 });

    const entries = entriesWith("WORKFLOW_EXPIRE_REFUSED");
    expect(entries).toHaveLength(1);
    expect(entries[0]?.attributes).toMatchObject({ refused: 1, codes: "[]" });
    expect(JSON.stringify(logs.records)).not.toMatch(SECRETS);
  });

  it("have no log entry when there are none", async () => {
    await seed(1, "1");

    expect(await run()).toEqual({ expired: 1, refused: 0 });
    expect(entriesWith("WORKFLOW_EXPIRE_REFUSED")).toEqual([]);
  });
});

describe("a record that fails", () => {
  it("does not stop the others when the database refuses its change, and the job fails", async () => {
    registerOnly({
      invoices: [
        expiringInvoices(
          withExpiry({
            onTransition: async (tx, change, { organizationId }) => {
              if (change.recordId === orderedId(2)) {
                await tx.statusChange.create({
                  data: {
                    id: change.statusChangeId,
                    organizationId,
                    workflow: change.workflow,
                    recordId: change.recordId,
                    toStatus: change.to,
                  },
                });
              }
            },
          }),
        ),
      ],
    });
    await seed(1, "1");
    await seed(2, "2");
    await seed(3, "3");

    const error = await rejectionOf(run());

    expect(error).toBeInstanceOf(JobFailure);
    expect(isFinalJobError(error)).toBe(false);
    expect(await statusesIn(world.orgA)).toEqual({
      "1": "expired",
      "2": "submitted",
      "3": "expired",
    });
    expect(await historyOf(world.orgA)).toHaveLength(2);
    expect(entriesWith("WORKFLOW_EXPIRE_FAILED")).toHaveLength(1);
  });

  function registerBroken(): string[] {
    const asked: string[] = [];
    const refuse: WorkflowTransition<"Invitation">["refuse"] = ({
      id,
      role,
      email,
    }) => {
      if (role === "broken") {
        asked.push(id);
        throw new Error(`Supplier Kowalski ${email} has no contract`);
      }
      return role === "kept" ? "invoices.kept" : null;
    };
    registerOnly({
      invoices: [expiringInvoices(withExpiry({ refuse }))],
      requests: [orders({ workflow: withOrderExpiry({ refuse }) })],
    });
    return asked;
  }

  it("has one log entry with codes and ids, and no text of the record anywhere", async () => {
    registerBroken();
    await seed(1, "broken");
    await seed(2, "broken");
    await seed(3, "1");

    const error = await rejectionOf(run());

    const entries = entriesWith("WORKFLOW_EXPIRE_FAILED");
    expect(entries).toHaveLength(2);
    expect(entries).toMatchObject([
      {
        level: "error",
        attributes: {
          workflow: "invoices.invoice",
          organizationId: world.orgA,
          recordId: "01a27925-0900-7000-8000-000000000001",
          err: "Error",
        },
      },
      {
        level: "error",
        attributes: {
          workflow: "invoices.invoice",
          organizationId: world.orgA,
          recordId: "01a27925-0900-7000-8000-000000000002",
          err: "Error",
        },
      },
    ]);
    expect(JSON.stringify(logs.records)).not.toMatch(SECRETS);
    expect(String((error as Error).message)).not.toMatch(SECRETS);
    expect((error as Error).cause).toBeUndefined();
  });

  it("does not stop the other workflows in any order, and the refused ones are still counted in the log", async () => {
    registerBroken();
    await seed(1, "broken");
    await seed(2, "kept");
    await seed(3, "kept");
    await seed(4, "4", "open");
    await seed(5, "broken", "open");
    await seed(6, "6");

    await rejectionOf(run());

    expect(await countIn(world.orgA, "closed")).toBe(1);
    expect(await countIn(world.orgA, "expired")).toBe(1);
    expect(entriesWith("WORKFLOW_EXPIRE_FAILED")).toHaveLength(2);
    expect(entriesWith("WORKFLOW_EXPIRE_REFUSED")).toMatchObject([
      { attributes: { workflow: "invoices.invoice", refused: 2 } },
    ]);
  });

  it("is tried once in a run, also when more than a page of them fail", async () => {
    const asked = registerBroken();
    await seedMany(world.anna, 121, (index) => ({
      id: orderedId(index),
      amount: index < 120 ? "broken" : "1",
      since: MARCH_1,
    }));

    await rejectionOf(run());

    expect(await countIn(world.orgA, "expired")).toBe(1);
    expect(asked).toHaveLength(120);
    expect(new Set(asked).size).toBe(120);
    expect(entriesWith("WORKFLOW_EXPIRE_FAILED")).toHaveLength(120);
  });

  it("is tried again by the job, and the others do not expire twice", async () => {
    let failures = 0;
    registerOnly({
      invoices: [
        expiringInvoices(
          withExpiry({
            onTransition: async (_tx, { recordId }) => {
              if (recordId === orderedId(1) && failures === 0) {
                failures += 1;
                throw new Error("the connection is lost");
              }
            },
          }),
        ),
      ],
    });
    await seed(1, "1");
    await seed(2, "2");
    vi.setSystemTime(new Date(APRIL_1));
    const { jobs, schedules } = await import("../../jobs");
    const registry = createJobRegistry({
      jobs: [{ module: "workflows", value: jobs }],
      schedules: [{ module: "workflows", value: schedules }],
    });
    const runtime = createMemoryJobRuntime({
      registry,
      timezone: "Europe/Warsaw",
    });
    const enqueue = createJobEnqueuer({
      registry: () => registry,
      runtimes: () => [runtime],
    });

    await enqueue(
      { organizationId: world.orgA, actorUserId: null, serviceMode: false },
      "workflows.expire" as never,
      {} as never,
    );

    expect(await runtime.drain()).toMatchObject([
      { job: "workflows.expire", status: "completed", attempts: 2 },
    ]);
    expect(await statusesIn(world.orgA)).toEqual({
      "1": "expired",
      "2": "expired",
    });
    expect(await historyOf(world.orgA)).toHaveLength(2);
    expect(probe.events).toHaveLength(2);
  });
});

describe("a workflow that cannot be read", () => {
  const throwing = () => {
    throw new Error("Supplier Kowalski has no department");
  };
  const unreadable = () => ({ id: "not-an-id" });
  const twoTransitions = withAutomatic({
    expire: { from: ["submitted", "approved"] },
    escalate: { from: ["rejected"], to: "escalated" },
  });

  it.each([
    ["where throws, first workflow", "requests.order", throwing],
    ["where throws, last workflow", "invoices.invoice", throwing],
    [
      "the database refuses where, first workflow",
      "requests.order",
      unreadable,
    ],
    [
      "the database refuses where, last workflow",
      "invoices.invoice",
      unreadable,
    ],
  ])(
    "is logged once without a record, and the other one is done: %s",
    async (_name, broken, where) => {
      const ordersFail = broken === "requests.order";
      registerOnly({
        invoices: [
          expiringInvoices(twoTransitions, ordersFail ? {} : { where }),
        ],
        requests: [
          orders({
            workflow: withOrderExpiry(),
            ...(ordersFail ? { where } : {}),
          }),
        ],
      });
      await seed(1, "invoice");
      await seed(2, "order", "open");

      const error = await rejectionOf(run());

      expect(error).toBeInstanceOf(JobFailure);
      expect(isFinalJobError(error)).toBe(false);
      expect(await statusesIn(world.orgA)).toEqual(
        ordersFail
          ? { invoice: "expired", order: "open" }
          : { invoice: "submitted", order: "closed" },
      );
      const entries = entriesWith("WORKFLOW_EXPIRE_FAILED");
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        level: "error",
        attributes: { workflow: broken, organizationId: world.orgA },
      });
      expect(entries[0]?.attributes).not.toHaveProperty("recordId");
      expect(JSON.stringify(logs.records)).not.toMatch(SECRETS);
      expect((error as Error).message).not.toMatch(SECRETS);
    },
  );
});

describe("the error of the job", () => {
  it("gives the number of failed records and unreadable workflows together", async () => {
    const broken = () => {
      throw new Error("Supplier Kowalski has no contract");
    };
    registerOnly({
      invoices: [expiringInvoices(withExpiry({ refuse: broken }))],
      requests: [orders({ workflow: withOrderExpiry(), where: broken })],
    });
    await seed(1, "1");
    await seed(2, "2");
    await seed(3, "3", "open");

    const error = await rejectionOf(run());

    expect((error as Error).message).toBe(
      "3 automatic transitions or workflows failed",
    );
  });
});

describe("a worker that stops during a run", () => {
  function stopAfterFirst(): AbortSignal {
    const controller = new AbortController();
    probe.onEvent = async () => {
      controller.abort(new Error("the worker stops"));
    };
    return controller.signal;
  }

  it("finishes the current record, and the next run goes on", async () => {
    await seed(1, "1");
    await seed(2, "2");
    await seed(3, "3");

    const error = await rejectionOf(run(stopAfterFirst()));

    expect(isFinalJobError(error)).toBe(false);
    expect(await countIn(world.orgA, "expired")).toBe(1);
    expect(await countIn(world.orgA, "submitted")).toBe(2);
    expect(await historyOf(world.orgA)).toHaveLength(1);
    expect(probe.audits).toHaveLength(1);
    expect(entriesWith("WORKFLOW_EXPIRE_FAILED")).toEqual([]);

    probe.onEvent = async () => undefined;
    expect(await run()).toEqual({ expired: 2, refused: 0 });
    expect(await historyOf(world.orgA)).toHaveLength(3);
  });

  it("does not begin the next workflow", async () => {
    registerOnly({
      invoices: [expiringInvoices()],
      requests: [orders({ workflow: withOrderExpiry() })],
    });
    await seed(1, "1");
    await seed(2, "2", "open");

    await rejectionOf(run(stopAfterFirst()));

    expect(await historyOf(world.orgA)).toHaveLength(1);
  });

  it("changes nothing when it stops before the first record", async () => {
    await seed(1, "1");

    await rejectionOf(run(AbortSignal.abort(new Error("the worker stops"))));

    expect(await statusesIn(world.orgA)).toEqual({ "1": "submitted" });
    expect(await run()).toEqual({ expired: 1, refused: 0 });
  });
});
