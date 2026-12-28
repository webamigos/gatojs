import { Client } from "pg";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { paidInvoiceConfig } =
    await import("../../__tests__/paid-invoice-access-fixture");
  return {
    default: {
      ...paidInvoiceConfig,
      security: { requestTenantGuard: "error" },
    },
  };
});
vi.mock("@/server-registry.generated", async () => {
  const { requestsRegistry } =
    await import("../../__tests__/requests-module-fixture");
  return requestsRegistry();
});
vi.mock("@/modules.data.generated", async () => {
  const { paidInvoiceModules } =
    await import("../../__tests__/paid-invoice-access-fixture");
  return { modules: paidInvoiceModules };
});

import { prisma } from "@/shared/lib/prisma";
import {
  approvalOf,
  approve,
  changeInvoice,
  createInvoice,
  outcomeOf,
} from "../../__tests__/invoice-world-fixture";
import {
  withHooks,
  withMarkPaid,
  type LooseHooks,
} from "../../__tests__/paid-invoice-workflow-fixture";
import {
  codeOf,
  createPaidInvoiceWorld,
  keptRowsOf,
  paymentOf,
  payInJob,
  storedInvoice,
  type PaidInvoiceWorld,
} from "../../__tests__/paid-invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  jobContextOf,
  statusOf,
  type RequestRow,
} from "../../__tests__/transition-world-fixture";

type Check = NonNullable<LooseHooks["check"]>;
type Given = Parameters<Check>[1];

const PAID = "approved -> paid";
const RECORDED = "submitted -> submitted";
const APPROVED = "submitted -> approved";

const VALUES = { paidOn: "2027-03-05", method: "transfer", note: " ok " };

const onTransition = vi.fn(async (): Promise<void> => undefined);

let world: PaidInvoiceWorld;
let invoice: RequestRow;
let big: RequestRow;

beforeEach(async () => {
  probe.reset();
  world = await createPaidInvoiceWorld();
  ({ invoice } = world);
  big = await createInvoice(world.anna, "12000");
});

afterAll(async () => {
  await prisma.$disconnect();
});

function pay(hooks: LooseHooks): Promise<string> {
  return outcomeOf(
    world.pay,
    paymentOf(invoice, VALUES),
    withMarkPaid({ onTransition, ...hooks }),
  );
}

async function expectStillApproved(): Promise<void> {
  expect(await storedInvoice(invoice)).toEqual({
    status: "approved",
    expiresAt: null,
  });
  expect(await keptRowsOf(invoice)).toEqual([]);
  expect(onTransition).not.toHaveBeenCalled();
}

describe("check of a transition", () => {
  it("undoes the change with its code", async () => {
    expect(
      await pay({
        check: async (tx, { record, organizationId }) => {
          const open = await tx.invitation.count({
            where: { organizationId, status: "submitted" },
          });
          return open === 1 && record.id === invoice.id
            ? "invoices.open-credit-note"
            : null;
        },
      }),
    ).toBe("invoices.open-credit-note");

    await expectStillApproved();
  });

  it("lets the change through with null, asked once, on the changed row and before the history", async () => {
    const seen: unknown[] = [];

    expect(
      await pay({
        check: async (tx, { organizationId }) => {
          const { status } = await tx.invitation.findFirstOrThrow({
            where: { id: invoice.id, organizationId },
            select: { status: true },
          });
          const rows = await tx.statusChange.count({
            where: { recordId: invoice.id, organizationId },
          });
          seen.push({ status, rows });
          return null;
        },
      }),
    ).toBe(PAID);

    expect(seen).toEqual([{ status: "paid", rows: 0 }]);
    expect(await keptRowsOf(invoice)).toHaveLength(1);
    expect(onTransition).toHaveBeenCalledTimes(1);
  });

  it("is not asked when refuse has a code", async () => {
    const check = vi.fn(async () => "invoices.open-credit-note");

    expect(await pay({ refuse: () => "invoices.own-invoice", check })).toBe(
      "invoices.own-invoice",
    );

    expect(check).not.toHaveBeenCalled();
    await expectStillApproved();
  });

  it.each([undefined, true, ""])(
    "saves nothing when it answers %j",
    async (answer) => {
      expect(await pay({ check: async () => answer })).toBe(
        "Error: workflow invoices.invoice: check of mark-paid must return an error code or null",
      );
      await expectStillApproved();
    },
  );

  it("saves nothing when it throws", async () => {
    expect(
      await pay({
        check: async () => {
          throw new Error("the ledger is down");
        },
      }),
    ).toBe("Error: the ledger is down");
    await expectStillApproved();
  });

  it("gets the invoice as it was, the cleaned values and the person", async () => {
    const given: Given[] = [];
    const before = await prisma.invitation.findFirstOrThrow({
      where: { id: invoice.id, organizationId: world.orgA },
    });

    await pay({
      check: async (_tx, asked) => {
        given.push(asked);
        return null;
      },
    });

    expect(before.status).toBe("approved");
    expect(given).toStrictEqual([
      {
        record: before,
        input: { paidOn: "2027-03-05", method: "transfer", note: "ok" },
        organizationId: world.orgA,
        userId: world.pay.userId,
      },
    ]);
  });

  it("gets nobody in a job, also when a person started it, and can refuse it", async () => {
    const given: Given[] = [];
    const ctx = jobContextOf(world.orgA, { actorUserId: world.ola.userId });

    expect(
      await codeOf(
        payInJob(
          ctx,
          paymentOf(invoice, VALUES),
          withMarkPaid({
            check: async (_tx, asked) => {
              given.push(asked);
              return "invoices.open-credit-note";
            },
          }),
        ),
      ),
    ).toBe("invoices.open-credit-note");

    expect(given).toMatchObject([
      {
        input: { paidOn: "2027-03-05", method: "transfer", note: "ok" },
        organizationId: world.orgA,
        userId: null,
      },
    ]);
    await expectStillApproved();
    expect(probe.audits).toEqual([]);
  });
});

describe("check of a transition with approvals", () => {
  it("refuses the first approval, and nothing is recorded", async () => {
    const workflow = withHooks("approve", {
      check: async (_tx, { userId }) =>
        userId === world.head.userId ? "invoices.over-budget" : null,
    });

    expect(await approve(world.head, big, workflow)).toBe(
      "invoices.over-budget",
    );

    expect(await statusOf(big)).toBe("submitted");
    expect(await keptRowsOf(big)).toEqual([]);
  });

  it("refuses the last approval, and the first one stays", async () => {
    const workflow = withHooks("approve", {
      check: async (_tx, { userId }) =>
        userId === world.fin.userId ? "invoices.over-budget" : null,
      onTransition,
    });

    expect(await approve(world.head, big, workflow)).toBe(RECORDED);
    expect(await approve(world.fin, big, workflow)).toBe(
      "invoices.over-budget",
    );

    expect(await statusOf(big)).toBe("submitted");
    expect(await keptRowsOf(big)).toMatchObject([
      { actorUserId: world.head.userId, toStatus: "submitted" },
    ]);
    expect(onTransition).not.toHaveBeenCalled();
  });

  it("asks again for the last approval when the row is locked by the change", async () => {
    const workflow = withHooks("approve", {
      check: async (tx, { organizationId }) => {
        const { status } = await tx.invitation.findFirstOrThrow({
          where: { id: big.id, organizationId },
          select: { status: true },
        });
        return status === "approved" ? "invoices.over-budget" : null;
      },
    });

    expect(await approve(world.head, big, workflow)).toBe(RECORDED);
    expect(await approve(world.fin, big, workflow)).toBe(
      "invoices.over-budget",
    );

    expect(await statusOf(big)).toBe("submitted");
    expect(await keptRowsOf(big)).toHaveLength(1);
  });

  it("gets the submitted invoice without values each time", async () => {
    const given: Given[] = [];
    const workflow = withHooks("approve", {
      check: async (_tx, asked) => {
        given.push(asked);
        return null;
      },
    });

    expect(await approve(world.head, big, workflow)).toBe(RECORDED);
    expect(given).toMatchObject([
      {
        record: { id: big.id, status: "submitted", role: "12000" },
        organizationId: world.orgA,
        userId: world.head.userId,
      },
    ]);
    expect(given[0]?.input).toBeUndefined();

    given.length = 0;
    expect(await approve(world.fin, big, workflow)).toBe(APPROVED);
    expect(new Set(given.map(({ record }) => record.status))).toEqual(
      new Set(["submitted"]),
    );
    expect(new Set(given.map(({ userId }) => userId))).toEqual(
      new Set([world.fin.userId]),
    );
  });

  it.each([undefined, true, ""])(
    "records no approval when it answers %j",
    async (answer) => {
      const workflow = withHooks("approve", { check: async () => answer });

      expect(await approve(world.head, big, workflow)).toBe(
        "Error: workflow invoices.invoice: check of approve must return an error code or null",
      );
      expect(await keptRowsOf(big)).toEqual([]);
    },
  );

  it("is not asked for a person who has already approved", async () => {
    const check = vi.fn(async (): Promise<string | null> => null);
    const workflow = withHooks("approve", { check });

    expect(await approve(world.head, big, workflow)).toBe(RECORDED);
    check.mockClear();
    check.mockResolvedValue("invoices.open-credit-note");

    expect(await approve(world.head, big, workflow)).toBe(
      "workflows.already-approved",
    );
    expect(check).not.toHaveBeenCalled();
    expect(await keptRowsOf(big)).toHaveLength(1);
  });

  it("is not asked for a person whose approval is not needed", async () => {
    const check = vi.fn(async () => "invoices.open-credit-note");
    const workflow = withHooks("approve", { check });
    const decider = { ...world.anna, memberRole: "decider" };

    expect(await approve(decider, big, workflow)).toBe(
      "workflows.approval-not-needed",
    );
    expect(await approve(world.pay, big, workflow)).toBe("core.denied");
    expect(check).not.toHaveBeenCalled();
    expect(await keptRowsOf(big)).toEqual([]);
  });

  it("is not asked after refuse or for an old round", async () => {
    const check = vi.fn(async () => "invoices.over-budget");
    const refusing = withHooks("approve", {
      refuse: () => "invoices.own-invoice",
      check,
    });
    const workflow = withHooks("approve", { check });
    const seen = await approvalOf(big, workflow);

    expect(await approve(world.head, big, refusing)).toBe(
      "invoices.own-invoice",
    );
    await changeInvoice(big, { role: "13000" });
    expect(await outcomeOf(world.head, seen, workflow)).toBe(
      "workflows.record-changed",
    );

    expect(check).not.toHaveBeenCalled();
    expect(await keptRowsOf(big)).toEqual([]);
  });
});

async function verbsOf(work: () => Promise<unknown>): Promise<string[]> {
  const query = vi.spyOn(Client.prototype, "query");
  try {
    await work();
    return query.mock.calls.map(([statement]) => {
      const { text = statement } = statement as unknown as { text?: unknown };
      const sql = String(text);
      const table = /"public"\."(\w+)"|(pg_advisory_xact_lock)\(/.exec(sql);
      const target = table?.[1] ?? table?.[2];
      return [sql.split(/\s/, 1)[0], target].filter(Boolean).join(" ");
    });
  } finally {
    query.mockRestore();
  }
}

describe("the queries of a transition", () => {
  it("are the same as before without check and values", async () => {
    const draft = await createInvoice(world.anna, "500", "draft");
    const submit = {
      recordId: draft.id,
      transition: "submit",
      from: "draft",
    };

    expect(
      await verbsOf(() =>
        outcomeOf(world.anna, submit, withHooks("submit", {})),
      ),
    ).toEqual([
      "BEGIN",
      "SELECT pg_advisory_xact_lock",
      "SELECT invitations",
      "UPDATE invitations",
      "SELECT invitations",
      "INSERT status_changes",
      "COMMIT",
    ]);
  });

  it("do not include an update when the values are wrong", async () => {
    const statements = await verbsOf(() =>
      outcomeOf(
        world.pay,
        paymentOf(invoice, { paidOn: "05.03.2027" }),
        withMarkPaid({}),
      ),
    );

    expect(statements.filter((verb) => /UPDATE|INSERT/.test(verb))).toEqual([]);
    expect(statements).not.toContain("COMMIT");
  });
});
