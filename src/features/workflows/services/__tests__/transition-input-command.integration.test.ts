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
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/shared/lib/auth", async () => {
  const { probe } = await import("../../__tests__/requests-module-fixture");
  return { auth: { api: { getSession: async () => probe.session } } };
});

import { z } from "zod";
import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  command,
  transitionPaidInvoiceAs,
} from "../../__tests__/paid-invoice-command-fixture";
import {
  paidInvoiceWorkflow,
  withMarkPaid,
} from "../../__tests__/paid-invoice-workflow-fixture";
import {
  createPaidInvoiceWorld,
  keptRowsOf,
  paymentOf,
  type PaidInvoiceWorld,
} from "../../__tests__/paid-invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import { statusOf } from "../../__tests__/transition-world-fixture";

const VALUES = { paidOn: "2027-03-05", method: "transfer", note: " ok " };
const ENTERED = /2027-03-05|transfer|\bok\b/;

let world: PaidInvoiceWorld;
let logs: LogCapture;

beforeEach(async () => {
  probe.reset();
  command.workflow = paidInvoiceWorkflow;
  world = await createPaidInvoiceWorld();
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function pay(changes: object = {}, person = world.pay) {
  return transitionPaidInvoiceAs(person, {
    ...paymentOf(world.invoice, VALUES),
    ...changes,
  });
}

async function storedReason(): Promise<string | null | undefined> {
  const row = await prisma.statusChange.findFirst({
    where: { organizationId: world.orgA, recordId: world.invoice.id },
    select: { reason: true },
  });
  return row?.reason;
}

async function expectNothingHappened(): Promise<void> {
  expect(await statusOf(world.invoice)).toBe("approved");
  expect(await keptRowsOf(world.invoice)).toEqual([]);
  expect(probe.events).toEqual([]);
  expect(probe.jobs).toEqual([]);
  expect(probe.audits).toEqual([]);
}

describe("a project command with values", () => {
  it("puts no value into the event, the queued job, the audit row or the log", async () => {
    const change = {
      workflow: "invoices.invoice",
      recordId: world.invoice.id,
      statusChangeId: expect.any(String),
      transition: "mark-paid",
      from: "approved",
      to: "paid",
    };

    expect(await pay()).toStrictEqual({ success: true, data: change });

    expect(await keptRowsOf(world.invoice)).toMatchObject([
      { keptValues: { paidOn: "2027-03-05", method: "transfer" } },
    ]);
    expect(probe.events.map(({ payload }) => payload)).toStrictEqual([change]);
    expect(probe.jobs).toHaveLength(1);
    expect(probe.audits).toHaveLength(1);
    expect(JSON.stringify(probe.events)).not.toMatch(ENTERED);
    expect(JSON.stringify(probe.jobs)).not.toMatch(ENTERED);
    expect(JSON.stringify(probe.audits)).not.toMatch(ENTERED);
    expect(JSON.stringify(logs.records)).not.toMatch(ENTERED);
  });

  it("puts no refused value into the answer or the log", async () => {
    const result = await pay({
      values: { paidOn: "2027-03-05", method: "secret-method", note: "ok" },
    });

    expect(result).toMatchObject({
      success: false,
      code: "workflows.input-invalid",
    });
    expect(JSON.stringify(result)).not.toMatch(/secret-method/);
    expect(logs.records.length).toBeGreaterThan(0);
    expect(JSON.stringify(logs.records)).not.toMatch(/secret-method/);
    expect(JSON.stringify(logs.records)).not.toMatch(ENTERED);
    await expectNothingHappened();
  });

  it("puts no value into the log when a rule of the project throws it", async () => {
    command.workflow = withMarkPaid({
      input: {
        schema: z.object({
          note: z.string().refine((text) => {
            throw new Error(`bad ${text}`);
          }),
        }),
        form: "custom",
      },
    });

    expect(await pay({ values: { note: "PRIVATE" } })).toMatchObject({
      success: false,
      code: "requests.transition-failed",
    });

    expect(JSON.stringify(logs.records)).toContain("the schema of mark-paid");
    expect(JSON.stringify(logs.records)).not.toContain("PRIVATE");
    await expectNothingHappened();
  });

  it("puts a text that check returns instead of a code into neither the answer nor the log", async () => {
    command.workflow = withMarkPaid({
      check: async () => "Credit note for J. Smith is open",
    });

    const result = await pay();

    expect(result).toMatchObject({
      success: false,
      code: "requests.transition-failed",
    });
    expect(JSON.stringify([result, logs.records])).not.toContain("Smith");
    await expectNothingHappened();
  });

  it("denies a person without the permission before it looks at the values", async () => {
    expect(await pay({ values: { paidOn: 1 } }, world.anna)).toMatchObject({
      success: false,
      code: "core.denied",
    });
    await expectNothingHappened();
  });

  it("says that the values are too large, not that the whole input is wrong", async () => {
    expect(
      await pay({ values: { ...VALUES, note: "x".repeat(10_000) } }),
    ).toMatchObject({ success: false, code: "workflows.input-too-large" });
    await expectNothingHappened();
  });

  it("answers with the code of check", async () => {
    command.workflow = withMarkPaid({
      check: async () => "invoices.open-credit-note",
    });

    expect(await pay()).toMatchObject({
      success: false,
      code: "invoices.open-credit-note",
    });
    await expectNothingHappened();
  });
});

describe("a project command with a reason", () => {
  beforeEach(() => {
    command.workflow = withMarkPaid({ reason: "required" });
  });

  it.each([
    ["is missing", undefined, "workflows.reason-required"],
    ["is blank", "   ", "workflows.reason-required"],
    ["is invisible", "\u200b\u2060", "workflows.reason-required"],
    ["is too long", "x".repeat(1001), "workflows.reason-too-long"],
    ["has a null character", "a\u0000b", "core.invalid-input"],
    ["has half of a character", "x\ud800", "core.invalid-input"],
  ])("says what is wrong when it %s", async (_what, reason, code) => {
    expect(await pay({ reason })).toMatchObject({ success: false, code });
    await expectNothingHappened();
  });

  it("stores the longest reason without the spaces around it", async () => {
    expect(await pay({ reason: ` ${"x".repeat(1000)}\n` })).toMatchObject({
      success: true,
    });

    expect(await storedReason()).toBe("x".repeat(1000));
  });

  it("stores no reason when an optional one is invisible", async () => {
    command.workflow = withMarkPaid({ reason: "optional" });

    expect(await pay({ reason: "\u200b\u2060" })).toMatchObject({
      success: true,
    });

    expect(await storedReason()).toBeNull();
  });
});
