import { renderToStaticMarkup } from "react-dom/server";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

// WHY: a day read or shown in the time zone of this server would become the day before.
vi.hoisted(() => {
  process.env.TZ = "America/Los_Angeles";
});

vi.mock("@/gato.config", async () => {
  const { paidInvoiceConfig } =
    await import("../../../__tests__/paid-invoice-access-fixture");
  return {
    default: {
      ...paidInvoiceConfig,
      security: { requestTenantGuard: "error" },
    },
  };
});
vi.mock("@/server-registry.generated", async () => {
  const { requestsRegistry } =
    await import("../../../__tests__/requests-module-fixture");
  return requestsRegistry();
});
vi.mock("@/modules.data.generated", async () => {
  const { paidInvoiceModules } =
    await import("../../../__tests__/paid-invoice-access-fixture");
  const invoices = { key: "invoices", nav: [], routePrefixes: [] };
  return { modules: [...paidInvoiceModules, invoices] };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", async () => {
  const { serverIntl } =
    await import("../../../__tests__/request-intl-fixture");
  return serverIntl;
});
vi.mock("@/i18n/routing", () => ({
  redirect: ({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  },
}));
vi.mock("@/shared/lib/auth", async () => {
  const { probe } = await import("../../../__tests__/requests-module-fixture");
  return { auth: { api: { getSession: async () => probe.session } } };
});

import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { outcomeOf } from "../../../__tests__/invoice-world-fixture";
import {
  paidInvoiceWorkflow,
  withMarkPaid,
} from "../../../__tests__/paid-invoice-workflow-fixture";
import {
  createPaidInvoiceWorld,
  paymentOf,
  type PaidInvoiceWorld,
} from "../../../__tests__/paid-invoice-world-fixture";
import { requestLocale } from "../../../__tests__/request-intl-fixture";
import { probe } from "../../../__tests__/requests-module-fixture";
import { StatusHistory } from "../../../components/status-history";
import type { Workflow } from "../../../define-workflow";
import { getStatusHistoryQuery } from "../../../server";

const workflow = paidInvoiceWorkflow as unknown as Workflow;

let world: PaidInvoiceWorld;

function signIn({ userId, organizationId }: OrgContext): void {
  probe.session = {
    user: { id: userId, role: "user" },
    session: {
      id: "session-1",
      activeOrganizationId: organizationId,
      impersonatedBy: null,
    },
  };
}

beforeEach(async () => {
  probe.reset();
  requestLocale.value = "en";
  world = await createPaidInvoiceWorld();
  await prisma.organization.update({
    where: { id: world.orgA },
    data: { timezone: "America/New_York" },
  });
  signIn(world.pay);
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function markPaid(): Promise<void> {
  expect(
    await outcomeOf(
      world.pay,
      paymentOf(world.invoice, {
        paidOn: "2027-03-05",
        method: "transfer",
        note: "PRIVATE",
      }),
      workflow,
    ),
  ).toBe("approved -> paid");
}

async function keep(
  keptValues: Prisma.InputJsonObject,
  change: Partial<Prisma.StatusChangeUncheckedCreateInput> = {},
): Promise<void> {
  await prisma.statusChange.create({
    data: {
      organizationId: world.orgA,
      workflow: "invoices.invoice",
      recordId: world.invoice.id,
      transition: "mark-paid",
      fromStatus: "approved",
      toStatus: "paid",
      actorUserId: world.pay.userId,
      keptValues,
      ...change,
    },
  });
}

async function valuesOf(read: Workflow = workflow) {
  const { rows } = await getStatusHistoryQuery(read, world.invoice.id);
  expect(rows).toHaveLength(1);
  return rows[0]?.values;
}

describe("the kept values of a payment", () => {
  it.each([
    [
      "en",
      [
        { label: "Payment date", text: "Mar 5, 2027" },
        { label: "Method", text: "Transfer" },
      ],
    ],
    [
      "pl",
      [
        { label: "Data płatności", text: "5 mar 2027" },
        { label: "Metoda", text: "Przelew" },
      ],
    ],
  ] as const)(
    "are in %s texts in the order of the fields, with the day that was entered",
    async (locale, values) => {
      await markPaid();
      requestLocale.value = locale;

      expect(await valuesOf()).toStrictEqual(values);
    },
  );

  it("are the only new part of the row, and nothing raw is next to them", async () => {
    await markPaid();

    const { rows } = await getStatusHistoryQuery(workflow, world.invoice.id);

    expect(rows).toStrictEqual([
      {
        id: expect.any(String),
        transition: "mark-paid",
        fromStatus: "approved",
        toStatus: "paid",
        reason: null,
        createdAt: expect.any(Date),
        actor: { kind: "user", name: expect.any(String) },
        support: false,
        values: [
          { label: "Payment date", text: "Mar 5, 2027" },
          { label: "Method", text: "Transfer" },
        ],
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain("PRIVATE");
  });

  it("are on the page of the invoice, and the note that is not kept is not", async () => {
    await markPaid();

    const html = renderToStaticMarkup(
      await StatusHistory({ workflow, recordId: world.invoice.id }),
    );
    const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

    expect(text).toMatch(/Payment date\s?: Mar 5, 2027/);
    expect(text).toMatch(/Method\s?: Transfer/);
    expect(html).not.toContain("PRIVATE");
    expect(html).not.toContain("Note");
  });

  it.each([
    ["2027-01-01", "Jan 1, 2027"],
    ["2027-12-31", "Dec 31, 2027"],
    ["2028-02-29", "Feb 29, 2028"],
  ])("do not move the day %s", async (paidOn, text) => {
    await keep({ paidOn });

    expect(await valuesOf()).toStrictEqual([{ label: "Payment date", text }]);
  });
});

describe("the day of a payment on a server in the east", () => {
  const { TZ } = process.env;

  afterEach(() => {
    process.env.TZ = TZ;
  });

  it("does not become the day before", async () => {
    process.env.TZ = "Asia/Tokyo";
    expect(new Date(2027, 2, 5).toISOString()).toBe("2027-03-04T15:00:00.000Z");
    await keep({ paidOn: "2027-03-05" });

    expect(await valuesOf()).toStrictEqual([
      { label: "Payment date", text: "Mar 5, 2027" },
    ]);
  });
});

describe("a row without kept values", () => {
  it.each([
    ["nothing", undefined],
    ["an empty object", {}],
    ["only null", { paidOn: null }],
    ["only an empty text", { note: "" }],
  ])("has no values key when %s is stored", async (_what, keptValues) => {
    await keep(keptValues as Prisma.InputJsonObject);

    const { rows } = await getStatusHistoryQuery(workflow, world.invoice.id);

    expect(rows).toHaveLength(1);
    expect(rows[0]).not.toHaveProperty("values");
  });
});

describe("the text of a kept value", () => {
  const withForm = (): Workflow =>
    withMarkPaid({
      input: {
        schema: z.object({
          sent: z.boolean(),
          fee: z.number(),
          note: z.string(),
        }),
        fields: {
          sent: { labelKey: "field-sent" },
          fee: { labelKey: "field-fee" },
          note: { labelKey: "field-note" },
        },
        keep: ["sent", "fee", "note"],
      },
    });

  it.each([
    ["en", true, { label: "Invoice sent", text: "Yes" }],
    ["en", false, { label: "Invoice sent", text: "No" }],
    ["pl", true, { label: "Faktura wysłana", text: "Tak" }],
    ["pl", false, { label: "Faktura wysłana", text: "Nie" }],
  ] as const)("in %s for %s is %o", async (locale, sent, value) => {
    await keep({ sent });
    requestLocale.value = locale;

    expect(await valuesOf(withForm())).toStrictEqual([value]);
  });

  it.each([
    ["en", 0, { label: "Fee", text: "0" }],
    ["en", 2027.5, { label: "Fee", text: "2027.5" }],
    ["pl", 2027.5, { label: "Opłata", text: "2027,5" }],
    ["en", 1234.56789, { label: "Fee", text: "1234.56789" }],
  ] as const)(
    "in %s for the number %d is %o, without a separator of thousands",
    async (locale, fee, value) => {
      await keep({ fee });
      requestLocale.value = locale;

      expect(await valuesOf(withForm())).toStrictEqual([value]);
    },
  );

  it("is not changed when it is markup", async () => {
    await keep({ note: "<b>x</b>" });
    expect(await valuesOf(withForm())).toStrictEqual([
      { label: "Note", text: "<b>x</b>" },
    ]);
  });

  it("does not become a date in a field of text", async () => {
    await keep({ note: "2027-03-05" });
    expect(await valuesOf(withForm())).toStrictEqual([
      { label: "Note", text: "2027-03-05" },
    ]);
  });
});

describe("a value that the definition no longer knows", () => {
  it("is shown last with its raw name when the field was removed", async () => {
    await keep({ account: "A1", method: "card" });

    expect(await valuesOf()).toStrictEqual([
      { label: "Method", text: "Card" },
      { label: "account", text: "A1" },
    ]);
  });

  it.each(["yes", "constructor", "toString"])(
    "is shown raw when the option %s was removed",
    async (method) => {
      await keep({ method });

      expect(await valuesOf()).toStrictEqual([
        { label: "Method", text: method },
      ]);
    },
  );

  it.each(["next week", "2027-02-30", "2027-03-05T10:00:00Z"])(
    "is shown as it is when it is no day of a calendar: %s",
    async (paidOn) => {
      await keep({ paidOn, method: "card" });

      expect(await valuesOf()).toStrictEqual([
        { label: "Payment date", text: paidOn },
        { label: "Method", text: "Card" },
      ]);
    },
  );

  it.each(["pay-old", "constructor", "submit"])(
    "has its raw name in a row of the transition %s, which has no input",
    async (transition) => {
      await keep({ paidOn: "2027-03-05" }, { transition });

      expect(await valuesOf()).toStrictEqual([
        { label: "paidOn", text: "2027-03-05" },
      ]);
    },
  );

  it("has its raw name when the name is one of every object", async () => {
    await keep({ constructor: "A1" });

    expect(await valuesOf()).toStrictEqual([
      { label: "constructor", text: "A1" },
    ]);
  });

  it("has yes or no and its raw name when it is true or false", async () => {
    await keep({ urgent: true });

    expect(await valuesOf()).toStrictEqual([{ label: "urgent", text: "Yes" }]);
  });
});

describe("the kept values of a form of the project", () => {
  it("have the labels of the definition, else the raw name", async () => {
    await keep({ account: "A1", lines: ["Desk", "Chair"] });

    expect(
      await valuesOf(
        withMarkPaid({
          input: {
            schema: z.object({
              lines: z.array(z.string()),
              account: z.string(),
            }),
            form: "custom",
            fields: undefined,
            labels: { lines: "field-lines" },
            keep: ["lines", "account"],
          },
        }),
      ),
    ).toStrictEqual([
      { label: "Lines", text: '["Desk","Chair"]' },
      { label: "account", text: "A1" },
    ]);
  });
});

describe("the isolation of kept values", () => {
  beforeEach(async () => {
    await keep({ method: "card" });
    await keep(
      { method: "BETA-ONLY" },
      { organizationId: world.orgB, actorUserId: world.neighbour.userId },
    );
    await keep({ method: "OTHER-WORKFLOW" }, { workflow: "invoices.order" });
    await keep(
      { method: "OTHER-RECORD" },
      { recordId: "01a27925-0900-7000-8000-000000000099" },
    );
  });

  it("shows only those of the organization, the workflow and the record", async () => {
    const history = await getStatusHistoryQuery(workflow, world.invoice.id);

    expect(history.rows.map(({ values }) => values)).toStrictEqual([
      [{ label: "Method", text: "Card" }],
    ]);
    expect(JSON.stringify(history)).not.toMatch(/BETA-ONLY|OTHER/);
  });

  it("shows the other organization only its own row of the same record id", async () => {
    signIn(world.neighbour);

    const history = await getStatusHistoryQuery(workflow, world.invoice.id);

    expect(history.rows.map(({ values }) => values)).toStrictEqual([
      [{ label: "Method", text: "BETA-ONLY" }],
    ]);
  });

  it("shows nothing to a visitor without a session", async () => {
    probe.session = null;

    await expect(
      getStatusHistoryQuery(workflow, world.invoice.id),
    ).rejects.toThrow("NEXT_REDIRECT /sign-in");
  });
});
