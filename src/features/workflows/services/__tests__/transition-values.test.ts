import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { paidInvoiceConfig } =
    await import("../../__tests__/paid-invoice-access-fixture");
  return { default: paidInvoiceConfig };
});
vi.mock("@/modules.data.generated", async () => {
  const { paidInvoiceModules } =
    await import("../../__tests__/paid-invoice-access-fixture");
  return { modules: paidInvoiceModules };
});

import { z } from "zod";
import {
  paidInvoiceWorkflow,
  paymentInput,
  withMarkPaid,
} from "../../__tests__/paid-invoice-workflow-fixture";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { applyTransition } from "../../api";
import type { TransitionInput } from "../../contracts/transition.schemas";
import type { Workflow, WorkflowTransaction } from "../../define-workflow";

const ORGANIZATION_ID = "01a27925-0900-7000-8000-00000000000a";

const payer: OrgContext = {
  userId: "01a27925-0900-7000-8000-0000000000a1",
  organizationId: ORGANIZATION_ID,
  orgRole: "member",
  memberRole: "payer",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "Europe/Warsaw",
};

const job = createTestJobContext({ organizationId: ORGANIZATION_ID });

const valid = { paidOn: "2027-03-05", method: "transfer" };

type Actor = Parameters<typeof applyTransition>[2];

interface Attempt {
  workflow?: Workflow;
  actor?: Actor;
  input?: Partial<TransitionInput>;
}

async function attempt(
  values: unknown,
  { workflow = paidInvoiceWorkflow, actor = payer, input = {} }: Attempt = {},
): Promise<{ code: string; touched: boolean }> {
  let touched = false;
  const database = new Proxy(
    {},
    {
      get() {
        touched = true;
        throw new Error("the database was reached");
      },
    },
  ) as WorkflowTransaction;
  const start = () =>
    applyTransition(database, workflow, actor, {
      recordId: "01a27925-0900-7000-8000-000000000001",
      transition: "mark-paid",
      from: "approved",
      ...input,
      ...(values !== undefined && { values }),
    } as TransitionInput);
  const error: unknown = await (
    actor === job ? runInJobScope(start) : start()
  ).catch((caught: unknown) => caught);
  const { code, message } = error as { code?: string; message: string };
  return { code: code ?? message, touched };
}

const INVALID = { code: "workflows.input-invalid", touched: false };
const TOO_LARGE = { code: "workflows.input-too-large", touched: false };
const REACHED = { code: "the database was reached", touched: true };

describe("values that do not fit the schema of the transition", () => {
  it.each([
    ["are missing", undefined],
    ["are empty", {}],
    ["have a date in another format", { ...valid, paidOn: "05.03.2027" }],
    ["have a day that does not exist", { ...valid, paidOn: "2027-02-30" }],
    ["have an unknown choice", { ...valid, method: "cash" }],
    ["have no method", { paidOn: "2027-03-05" }],
    ["have a value of another type", { ...valid, note: 7 }],
    ["have a note that is too long", { ...valid, note: "x".repeat(501) }],
    ["are null", null],
    ["are a list", [valid]],
    ["are a text", "2027-03-05"],
  ])(
    "are refused before the first query when they %s",
    async (_what, values) => {
      expect(await attempt(values)).toEqual(INVALID);
      expect(await attempt(values, { actor: job })).toEqual(INVALID);
    },
  );

  it.each([
    ["a big whole number", BigInt(10)],
    ["a null character", "a\u0000b"],
    ["half of a character", "x\ud800"],
  ])("are refused when the note is %s", async (_what, note) => {
    expect(await attempt({ ...valid, note })).toEqual(INVALID);
  });

  it("are refused when a text inside a list cannot be stored", async () => {
    const workflow = withMarkPaid({
      input: {
        schema: z.object({ lines: z.array(z.string()) }),
        form: "custom",
      },
    });

    expect(await attempt({ lines: ["a"] }, { workflow })).toEqual(REACHED);
    expect(await attempt({ lines: ["a", "b\u0000"] }, { workflow })).toEqual(
      INVALID,
    );
  });

  it("are refused when they contain themselves", async () => {
    const note: Record<string, unknown> = {};
    note.note = note;

    expect(await attempt({ ...valid, note })).toEqual(INVALID);
  });
});

describe("a rule of the project in the schema", () => {
  function withRule(message: string): Workflow {
    return withMarkPaid({
      input: {
        ...paymentInput,
        schema: paymentInput.schema.refine(
          ({ paidOn }) => paidOn < "2027-04-01",
          message,
        ),
      },
    });
  }

  const late = { ...valid, paidOn: "2027-04-01" };

  it("answers with its own code of the feature", async () => {
    const workflow = withRule("invoices.date-in-future");

    expect(await attempt(late, { workflow })).toEqual({
      code: "invoices.date-in-future",
      touched: false,
    });
    expect(await attempt(valid, { workflow })).toEqual(REACHED);
  });

  it.each([
    "Too late",
    "other.code",
    "core.denied",
    "core.invalid-input",
    "workflows.status-changed",
    "invoices.Too late",
    "invoices",
    "invoices.",
    "",
  ])("answers with the general code for the message %j", async (message) => {
    expect(await attempt(late, { workflow: withRule(message) })).toEqual(
      INVALID,
    );
  });
});

describe("a schema that the engine cannot use", () => {
  function withNote(note: z.ZodType): Workflow {
    return withMarkPaid({
      input: { schema: z.object({ note }), form: "custom" },
    });
  }

  it.each([
    ["an async rule", z.string().refine(async () => true)],
    ["an async change", z.string().transform(async (text) => text)],
  ])("names the workflow and the transition for %s", async (_what, note) => {
    const workflow = withNote(note);
    const expected = {
      code: "workflow invoices.invoice: the schema of mark-paid cannot be async; ask the database in check",
      touched: false,
    };

    expect(await attempt({ note: "PRIVATE" }, { workflow })).toEqual(expected);
    expect(
      await attempt({ note: "PRIVATE" }, { workflow, actor: job }),
    ).toEqual(expected);
  });

  it("names them for a rule that throws, without the text of its error", async () => {
    const workflow = withNote(
      z.string().refine((text) => {
        throw new Error(`bad ${text}`);
      }),
    );

    expect(await attempt({ note: "PRIVATE" }, { workflow })).toEqual({
      code: "workflow invoices.invoice: the schema of mark-paid threw an error",
      touched: false,
    });
  });
});

describe("the size of the values", () => {
  const free = withMarkPaid({
    input: {
      schema: z.object({ note: z.string() }),
      fields: { note: { labelKey: "field-note" } },
    },
  });

  it("is at most 10,000 characters as JSON", async () => {
    expect(
      await attempt({ note: "x".repeat(9_989) }, { workflow: free }),
    ).toEqual(REACHED);
    expect(
      await attempt({ note: "x".repeat(9_990) }, { workflow: free }),
    ).toEqual(TOO_LARGE);
  });

  it("is counted as JSON, where a new line has two characters", async () => {
    expect(
      await attempt({ note: "\n".repeat(4_994) }, { workflow: free }),
    ).toEqual(REACHED);
    expect(
      await attempt({ note: "\n".repeat(4_995) }, { workflow: free }),
    ).toEqual(TOO_LARGE);
  });

  it("is checked before the schema", async () => {
    expect(
      await attempt({ paidOn: "05.03.2027", extra: "x".repeat(10_000) }),
    ).toEqual(TOO_LARGE);
  });

  it("counts fields that the schema does not know", async () => {
    expect(
      await attempt(
        { note: "", extra: "x".repeat(10_000) },
        { workflow: free },
      ),
    ).toEqual(TOO_LARGE);
  });

  it("is checked in a job too", async () => {
    expect(
      await attempt(
        { note: "x".repeat(9_990) },
        { workflow: free, actor: job },
      ),
    ).toEqual(TOO_LARGE);
  });
});

describe("the size of the kept values", () => {
  const kept = withMarkPaid({
    input: {
      schema: z.object({ note: z.string(), other: z.string().optional() }),
      fields: {
        note: { labelKey: "field-note" },
        other: { labelKey: "field-other" },
      },
      keep: ["note"],
    },
  });

  it("is at most 4,000 characters as JSON", async () => {
    expect(
      await attempt({ note: "x".repeat(3_989) }, { workflow: kept }),
    ).toEqual(REACHED);
    expect(
      (await attempt({ note: "x".repeat(3_990) }, { workflow: kept })).code,
    ).toBe("workflows.input-too-large");
  });

  it("does not count a value that is not kept", async () => {
    expect(
      await attempt({ note: "", other: "x".repeat(5_000) }, { workflow: kept }),
    ).toEqual(REACHED);
  });
});

describe("the order of the checks", () => {
  const wrong = { paidOn: "05.03.2027" };

  it("asks for the permission before it looks at the values", async () => {
    const member = { ...payer, memberRole: "member" };

    expect(await attempt(wrong, { actor: member })).toEqual({
      code: "core.denied",
      touched: false,
    });
    expect(
      await attempt({ note: "x".repeat(20_000) }, { actor: member }),
    ).toEqual({ code: "core.denied", touched: false });
  });

  it("asks for the reason and the status before the values", async () => {
    const workflow = withMarkPaid({ reason: "required" });

    expect(await attempt(wrong, { workflow })).toEqual({
      code: "workflows.reason-required",
      touched: false,
    });
    expect(
      await attempt(wrong, {
        workflow,
        input: { from: "submitted", reason: "Paid" },
      }),
    ).toEqual({ code: "workflows.transition-not-allowed", touched: false });
    expect(
      await attempt(wrong, { workflow, input: { reason: "Paid" } }),
    ).toEqual(INVALID);
  });
});

describe("a transition without input", () => {
  it.each([
    ["a person", { ...payer, orgRole: "owner", memberRole: "owner" } as const],
    ["a job", job],
  ])("refuses values that are too large from %s", async (_who, actor) => {
    const submit = {
      actor,
      input: { transition: "submit", from: "draft" },
    };

    expect(await attempt({ note: "x".repeat(9_989) }, submit)).toEqual(REACHED);
    expect(await attempt({ note: "x".repeat(9_990) }, submit)).toEqual(
      TOO_LARGE,
    );
  });

  it.each([
    {},
    valid,
    { anything: ["goes"] },
    { note: "a\u0000b" },
    { lines: ["x\ud800"] },
  ])("ignores the values %j", async (values) => {
    expect(
      await attempt(values, {
        actor: { ...payer, orgRole: "owner", memberRole: "owner" },
        input: { transition: "submit", from: "draft" },
      }),
    ).toEqual(REACHED);
  });
});
