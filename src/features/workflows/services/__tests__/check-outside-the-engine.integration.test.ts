import { Client } from "pg";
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
vi.mock("next-intl/server", async () => {
  const { serverIntl } = await import("../../__tests__/request-intl-fixture");
  return serverIntl;
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));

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
  invoiceWorkflow,
  withInvoiceApprove,
} from "../../__tests__/invoice-workflow-fixture";
import {
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import type { LooseHooks } from "../../__tests__/paid-invoice-workflow-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import { inRequestOf } from "../../__tests__/transition-world-fixture";
import { registerOnly } from "../../__tests__/waiting-registry-fixture";
import { seedRecord } from "../../__tests__/waiting-rows-fixture";
import { availableTransitions } from "../../server";
import { waitingRecords } from "../waiting-records";

const MARCH_1 = "2027-03-01T10:00:00.000Z";
const APRIL_1 = "2027-03-31T22:20:00.000Z";

let world: InvoiceWorld;
let logs: LogCapture;

beforeEach(async () => {
  probe.reset();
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

function checked(check: LooseHooks["check"]) {
  return { check } as object;
}

function seed(index: number, amount: string) {
  return seedRecord(world.anna, {
    id: orderedId(index),
    amount,
    since: MARCH_1,
  });
}

function entryWith(code: string) {
  return logs.records.filter(({ attributes }) => attributes?.code === code);
}

describe("check in the menu", () => {
  it("is not asked, and the menu has the transition with the queries of today", async () => {
    const check = vi.fn(async () => "invoices.over-budget");
    const { id } = await seed(1, "12000");
    const record = await prisma.invitation.findFirstOrThrow({
      where: { id, organizationId: world.orgA },
    });
    const query = vi.spyOn(Client.prototype, "query");

    const menuOf = async (workflow: typeof invoiceWorkflow) => {
      query.mockClear();
      const views = await inRequestOf(world.head, () =>
        availableTransitions(workflow, world.head, record),
      );
      return {
        names: views.map(({ name }) => name),
        queries: query.mock.calls.length,
      };
    };
    const without = await menuOf(invoiceWorkflow);
    const withCheck = await menuOf(withInvoiceApprove(checked(check)));
    query.mockRestore();

    expect(without).toEqual({
      names: ["approve", "reject", "withdraw"],
      queries: 1,
    });
    expect(withCheck).toEqual({
      names: ["approve", "reject", "withdraw"],
      queries: 1,
    });
    expect(check).not.toHaveBeenCalled();
  });
});

describe("check in the waiting list", () => {
  it("is not asked, so a record that it would refuse still waits", async () => {
    const check = vi.fn(async () => "invoices.over-budget");
    const { id } = await seed(1, "12000");
    registerOnly({
      invoices: [expiringInvoices(withInvoiceApprove(checked(check)))],
    });

    const { rows } = await inRequestOf(world.head, () =>
      waitingRecords(world.head, { limit: 50 }),
    );

    expect(rows.map(({ recordId }) => recordId)).toEqual([id]);
    expect(check).not.toHaveBeenCalled();
  });
});

describe("check of an automatic transition", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(MARCH_1) });
  });

  function expire() {
    return runExpiry({
      organizationId: world.orgA,
      at: APRIL_1,
      actorUserId: world.ola.userId,
    });
  }

  it("keeps the record and counts it as refused, and the next one expires", async () => {
    const asked: unknown[] = [];
    registerOnly({
      invoices: [
        expiringInvoices(
          withExpiry(
            checked(async (_tx, { record, input, userId }) => {
              asked.push({ amount: record.role, input, userId });
              return record.role === "1" ? "invoices.open-credit-note" : null;
            }),
          ),
        ),
      ],
    });
    await seed(1, "1");
    await seed(2, "2");

    expect(await expire()).toEqual({ expired: 1, refused: 1 });

    expect(await statusesIn(world.orgA)).toEqual({
      "1": "submitted",
      "2": "expired",
    });
    expect(asked).toEqual([
      { amount: "1", input: undefined, userId: null },
      { amount: "2", input: undefined, userId: null },
    ]);
    expect(entryWith("WORKFLOW_EXPIRE_REFUSED")).toMatchObject([
      { attributes: { refused: 1 } },
    ]);
  });

  it("is a failure of the run, not a refusal, when it answers undefined", async () => {
    registerOnly({
      invoices: [expiringInvoices(withExpiry(checked(async () => undefined)))],
    });
    await seed(1, "1");

    await expect(expire()).rejects.toThrow(
      "1 automatic transitions or workflows failed",
    );

    expect(await statusesIn(world.orgA)).toEqual({ "1": "submitted" });
    expect(entryWith("WORKFLOW_EXPIRE_FAILED")).toHaveLength(1);
  });
});
