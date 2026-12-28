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

import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  createInvoice,
  outcomeOf,
} from "../../__tests__/invoice-world-fixture";
import {
  paidInvoiceWorkflow,
  paymentInput,
  withHooks,
  withMarkPaid,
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
  inRequestOf,
  jobContextOf,
  type RequestRow,
} from "../../__tests__/transition-world-fixture";
import { applyTransition } from "../../api";
import type { Workflow } from "../../define-workflow";

const PAID = "approved -> paid";

const VALUES = { paidOn: "2027-03-05", method: "transfer", note: " ok " };

const onTransition = vi.fn(
  async (..._given: unknown[]): Promise<void> => undefined,
);

let world: PaidInvoiceWorld;
let invoice: RequestRow;

beforeEach(async () => {
  probe.reset();
  world = await createPaidInvoiceWorld();
  ({ invoice } = world);
});

afterAll(async () => {
  await prisma.$disconnect();
});

function pay(
  values: Record<string, unknown> | undefined,
  workflow: Workflow = paidInvoiceWorkflow,
  person: OrgContext = world.pay,
): Promise<string> {
  return outcomeOf(person, paymentOf(invoice, values), workflow);
}

function rowsWithoutValues(): Promise<number> {
  return prisma.statusChange.count({
    where: {
      organizationId: world.orgA,
      keptValues: { equals: Prisma.DbNull },
    },
  });
}

async function expectNothingChanged(): Promise<void> {
  expect(await storedInvoice(invoice)).toEqual({
    status: "approved",
    expiresAt: null,
  });
  expect(await keptRowsOf(invoice)).toEqual([]);
}

describe("a transition with values", () => {
  it("gives the cleaned values to the hook and keeps the named ones", async () => {
    expect(await pay(VALUES, withMarkPaid({ onTransition }))).toBe(PAID);

    expect(onTransition).toHaveBeenCalledTimes(1);
    expect(onTransition.mock.calls[0]?.[3]).toStrictEqual({
      paidOn: "2027-03-05",
      method: "transfer",
      note: "ok",
    });
    expect(await keptRowsOf(invoice)).toStrictEqual([
      {
        transition: "mark-paid",
        toStatus: "paid",
        source: "user",
        actorUserId: world.pay.userId,
        keptValues: { paidOn: "2027-03-05", method: "transfer" },
      },
    ]);
  });

  it("saves what the hook writes together with the status", async () => {
    expect(await pay(VALUES)).toBe(PAID);

    expect(await storedInvoice(invoice)).toEqual({
      status: "paid",
      expiresAt: new Date("2027-03-05T00:00:00.000Z"),
    });
  });

  it("gives the hook and the history only fields of the schema", async () => {
    const check = vi.fn(async (_tx: unknown, _given: unknown) => null);
    const values = {
      paidOn: "2027-03-05",
      method: "transfer",
      organizationId: world.orgB,
      extra: 1,
    };

    expect(await pay(values, withMarkPaid({ check, onTransition }))).toBe(PAID);

    expect(onTransition.mock.calls[0]?.[3]).toStrictEqual({
      paidOn: "2027-03-05",
      method: "transfer",
    });
    expect(onTransition.mock.calls[0]?.[2]).toEqual({
      organizationId: world.orgA,
      actorUserId: world.pay.userId,
    });
    expect(check.mock.calls[0]?.[1]).toMatchObject({
      organizationId: world.orgA,
    });
    expect(
      (check.mock.calls[0]?.[1] as { input: unknown }).input,
    ).toStrictEqual({ paidOn: "2027-03-05", method: "transfer" });
    expect(await keptRowsOf(invoice)).toMatchObject([
      { keptValues: { paidOn: "2027-03-05", method: "transfer" } },
    ]);
    expect(JSON.stringify(await keptRowsOf(invoice))).not.toContain(world.orgB);
  });

  it("keeps the value from after the cleaning, and leaves out a missing one", async () => {
    const workflow = withMarkPaid({
      input: { ...paymentInput, keep: ["paidOn", "note"] },
    });

    expect(await pay(VALUES, workflow)).toBe(PAID);
    const other = await createInvoice(world.anna, "700", "approved");
    expect(
      await outcomeOf(
        world.pay,
        paymentOf(other, { paidOn: "2027-03-06", method: "card" }),
        workflow,
      ),
    ).toBe(PAID);

    expect((await keptRowsOf(invoice))[0]?.keptValues).toStrictEqual({
      paidOn: "2027-03-05",
      note: "ok",
    });
    expect((await keptRowsOf(other))[0]?.keptValues).toStrictEqual({
      paidOn: "2027-03-06",
    });
  });

  it("keeps nothing when the definition names nothing", async () => {
    const { schema, fields } = paymentInput;

    expect(await pay(VALUES, withMarkPaid({ input: { schema, fields } }))).toBe(
      PAID,
    );

    expect(await keptRowsOf(invoice)).toHaveLength(1);
    expect(await rowsWithoutValues()).toBe(1);
  });

  it("takes missing values as empty ones when no field is required", async () => {
    const workflow = withMarkPaid({
      input: {
        schema: z.object({ note: z.string().optional() }),
        fields: { note: { labelKey: "field-note" } },
      },
      onTransition,
    });

    expect(await pay(undefined, workflow)).toBe(PAID);

    expect(onTransition.mock.calls[0]?.[3]).toStrictEqual({});
  });

  it("gives an object that a custom form sent to the hook and the history", async () => {
    const workflow = withMarkPaid({
      input: {
        schema: z.object({ lines: z.array(z.object({ net: z.int() })) }),
        form: "custom",
        keep: ["lines"],
      },
      onTransition,
    });

    expect(await pay({ lines: [{ net: 5, gross: 6 }] }, workflow)).toBe(PAID);

    expect(onTransition.mock.calls[0]?.[3]).toStrictEqual({
      lines: [{ net: 5 }],
    });
    expect((await keptRowsOf(invoice))[0]?.keptValues).toStrictEqual({
      lines: [{ net: 5 }],
    });
  });

  it("changes the status once for a double call", async () => {
    const outcomes = await Promise.all([pay(VALUES), pay(VALUES)]);

    expect(outcomes.toSorted()).toEqual([PAID, "workflows.status-changed"]);
    expect(await keptRowsOf(invoice)).toHaveLength(1);
  });

  it("does not find an invoice of another organization", async () => {
    const foreign = await createInvoice(world.neighbour, "500", "approved");

    expect(
      await outcomeOf(
        world.pay,
        paymentOf(foreign, VALUES),
        paidInvoiceWorkflow,
      ),
    ).toBe("workflows.record-not-found");

    expect(await storedInvoice(foreign)).toEqual({
      status: "approved",
      expiresAt: null,
    });
    expect(await keptRowsOf(foreign)).toEqual([]);
  });
});

describe("values that are refused", () => {
  it.each([
    ["missing", undefined, "workflows.input-invalid"],
    ["empty", {}, "workflows.input-invalid"],
    [
      "wrong",
      { paidOn: "05.03.2027", method: "transfer" },
      "workflows.input-invalid",
    ],
    [
      "too large",
      { ...VALUES, note: "x".repeat(10_000) },
      "workflows.input-too-large",
    ],
  ])("change nothing when they are %s", async (_what, values, code) => {
    const hooks = { check: vi.fn(async () => null), onTransition };

    expect(await pay(values, withMarkPaid(hooks))).toBe(code);

    await expectNothingChanged();
    expect(hooks.check).not.toHaveBeenCalled();
    expect(onTransition).not.toHaveBeenCalled();
  });

  it("change nothing when the kept ones have 4,001 characters", async () => {
    const workflow = withMarkPaid({
      input: {
        schema: z.object({ note: z.string() }),
        fields: { note: { labelKey: "field-note" } },
        keep: ["note"],
      },
      onTransition,
    });

    expect(await pay({ note: "x".repeat(3_990) }, workflow)).toBe(
      "workflows.input-too-large",
    );
    await expectNothingChanged();
    expect(onTransition).not.toHaveBeenCalled();

    expect(await pay({ note: "x".repeat(3_989) }, workflow)).toBe(PAID);
    expect((await keptRowsOf(invoice))[0]?.keptValues).toStrictEqual({
      note: "x".repeat(3_989),
    });
  });

  it("leave no status, history row or kept value when the hook throws", async () => {
    const workflow = withMarkPaid({
      onTransition: async () => {
        throw new Error("the ledger is closed");
      },
    });

    expect(await pay(VALUES, workflow)).toBe("Error: the ledger is closed");

    await expectNothingChanged();
  });
});

describe("values for a transition without input", () => {
  it("are ignored, not kept and not given to the hook", async () => {
    const draft = await createInvoice(world.anna, "500", "draft");
    const input = {
      ...paymentOf(draft, VALUES),
      transition: "submit",
      from: "draft",
    };

    expect(
      await outcomeOf(world.anna, input, withHooks("submit", { onTransition })),
    ).toBe("draft -> submitted");

    expect(onTransition).toHaveBeenCalledTimes(1);
    expect(onTransition.mock.calls[0]?.[3]).toBeUndefined();
    expect(await keptRowsOf(draft)).toMatchObject([{ toStatus: "submitted" }]);
    expect(await rowsWithoutValues()).toBe(1);
  });
});

describe("a job that sends values", () => {
  it("changes the status with source system, the cleaned and the kept values", async () => {
    const ctx = jobContextOf(world.orgA, { actorUserId: world.ola.userId });

    const change = await payInJob(
      ctx,
      paymentOf(invoice, VALUES),
      withMarkPaid({ onTransition }),
    );

    expect(change).toMatchObject({ from: "approved", to: "paid" });
    expect(onTransition.mock.calls[0]?.[3]).toStrictEqual({
      paidOn: "2027-03-05",
      method: "transfer",
      note: "ok",
    });
    expect(await keptRowsOf(invoice)).toStrictEqual([
      {
        transition: "mark-paid",
        toStatus: "paid",
        source: "system",
        actorUserId: world.ola.userId,
        keptValues: { paidOn: "2027-03-05", method: "transfer" },
      },
    ]);
  });

  it.each([undefined, {}, { paidOn: "2027-03-05", method: "cash" }])(
    "is refused with %j",
    async (values) => {
      expect(
        await codeOf(
          payInJob(jobContextOf(world.orgA), paymentOf(invoice, values)),
        ),
      ).toBe("workflows.input-invalid");
      await expectNothingChanged();
      expect(probe.events).toEqual([]);
      expect(probe.audits).toEqual([]);
    },
  );
});

describe("three invoices with the same values", () => {
  it("are checked one by one, so the paid one does not stop the others", async () => {
    const second = await createInvoice(world.anna, "600", "paid");
    const third = await createInvoice(world.anna, "700", "approved");
    const outcomes: string[] = [];

    for (const record of [invoice, second, third]) {
      outcomes.push(
        await codeOf(
          inRequestOf(world.pay, () =>
            prisma.$transaction((tx) =>
              applyTransition(
                tx,
                paidInvoiceWorkflow,
                world.pay,
                paymentOf(record, VALUES),
              ),
            ),
          ),
        ),
      );
    }

    expect(outcomes).toEqual(["done", "workflows.status-changed", "done"]);
    const kept = { keptValues: { paidOn: "2027-03-05", method: "transfer" } };
    expect(await keptRowsOf(invoice)).toMatchObject([kept]);
    expect(await keptRowsOf(second)).toEqual([]);
    expect(await keptRowsOf(third)).toMatchObject([kept]);
  });
});
