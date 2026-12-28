import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("@/shared/lib/prisma", () => {
  throw new Error("a definition must not load the database client");
});
vi.mock("next-intl/server", () => {
  throw new Error("a definition must not load a server-only library");
});

type LooseTransition = Record<string, unknown>;

let defineLoosely: (definition: object) => unknown;

beforeEach(async () => {
  vi.resetModules();
  const fresh = await import("../define-workflow");
  defineLoosely = fresh.defineWorkflow as unknown as typeof defineLoosely;
});

const status = { labelKey: "status", badge: "outline" };

const markPaid = {
  from: ["approved"],
  to: "paid",
  permission: null,
  labelKey: "transition",
};

function definitionError(transitions: Record<string, LooseTransition>): string {
  try {
    defineLoosely({
      key: "invoices.invoice",
      model: "Invitation",
      field: "status",
      since: "createdAt",
      initial: "approved",
      statuses: { approved: status, paid: status },
      transitions: Object.fromEntries(
        Object.entries(transitions).map(([name, parts]) => [
          name,
          { ...markPaid, ...parts },
        ]),
      ),
    });
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "accepted";
}

function shown(schema: z.ZodType, name = "value", field: object = {}) {
  return {
    schema: z.object({ [name]: schema }),
    fields: { [name]: { labelKey: "field", ...field } },
  };
}

const text = shown(z.string());

function errorOfInput(input: object): string {
  return definitionError({ "mark-paid": { input } });
}

describe("a transition with fields", () => {
  it("cannot have approvals too", () => {
    expect(
      definitionError({
        "mark-paid": {
          input: text,
          approvals: { covers: ["amount"], needs: () => ["invoices.decide"] },
        },
      }),
    ).toBe(
      "workflow invoices.invoice: mark-paid cannot have input and approvals",
    );
  });

  it("cannot be automatic, because nobody enters the values", () => {
    expect(definitionError({ expire: { input: text, afterDays: 30 } })).toBe(
      "workflow invoices.invoice: expire is automatic and cannot have input",
    );
  });

  it("can be the decision of one person with a reason and a check", () => {
    expect(
      definitionError({
        "mark-paid": {
          input: text,
          decision: true,
          reason: "required",
          check: async () => null,
        },
      }),
    ).toBe("accepted");
  });
});

describe("check without fields", () => {
  it.each([
    [
      "approvals",
      { approvals: { covers: ["amount"], needs: () => ["invoices.decide"] } },
    ],
    ["a deadline", { afterDays: 30 }],
  ])("can be next to %s", (_what, parts) => {
    expect(
      definitionError({ "mark-paid": { ...parts, check: async () => null } }),
    ).toBe("accepted");
  });
});

describe("a schema that the dialog cannot show", () => {
  it.each([
    ["a list", z.array(z.string())],
    ["an optional list", z.array(z.string()).optional()],
    ["an object", z.object({ amount: z.number() })],
    ["a map", z.record(z.string(), z.string())],
    ["one of two kinds", z.union([z.string(), z.number()])],
    ["anything", z.unknown()],
    ["a date object", z.date()],
    ["a big whole number", z.bigint()],
    ["a date with a time", z.iso.datetime()],
    ["an optional date with a time", z.iso.datetime().optional()],
    ["a list that can be null", z.array(z.string()).nullable()],
  ])("is refused for %s", (_what, schema) => {
    expect(errorOfInput(shown(schema, "lines"))).toBe(
      'workflow invoices.invoice: mark-paid cannot show field lines; use form: "custom"',
    );
  });

  it("is named also when it is not the first field", () => {
    expect(
      errorOfInput({
        schema: z.object({ note: z.string(), lines: z.array(z.string()) }),
        fields: {
          note: { labelKey: "field" },
          lines: { labelKey: "field" },
        },
      }),
    ).toBe(
      'workflow invoices.invoice: mark-paid cannot show field lines; use form: "custom"',
    );
  });

  it.each([
    ["a list", z.array(z.string())],
    ["a date object", z.date()],
    ["a big whole number", z.bigint()],
  ])("is accepted in a custom form for %s", (_what, schema) => {
    expect(
      errorOfInput({ schema: z.object({ lines: schema }), form: "custom" }),
    ).toBe("accepted");
  });
});

describe("a schema that the dialog can show", () => {
  it.each([
    ["a text", z.string().trim().min(1).max(500).optional(), {}],
    ["a long text", z.string(), { multiline: true }],
    ["a number", z.number().min(0), {}],
    ["a whole number", z.int(), {}],
    ["a date", z.iso.date(), {}],
    [
      "a choice",
      z.enum(["transfer", "card"]),
      { options: { transfer: "t", card: "c" } },
    ],
    ["a checkbox", z.boolean(), {}],
    ["a date that can be null", z.iso.date().nullable(), {}],
    ["an amount as a text with a pattern", z.string().regex(/^\d+$/), {}],
    [
      "a date with a rule of the project",
      z.iso.date().refine(() => true, "invoices.date-in-future"),
      {},
    ],
  ])("is accepted for %s", (_what, schema, field) => {
    expect(errorOfInput(shown(schema, "value", field))).toBe("accepted");
  });
});

describe("the kept values", () => {
  it.each([
    "apiToken",
    "password",
    "cardPwd",
    "client_secret",
    "accessKey",
    "backupCodes",
  ])("cannot be %s, which looks like a secret", (name) => {
    expect(errorOfInput({ ...shown(z.string(), name), keep: [name] })).toBe(
      `workflow invoices.invoice: mark-paid cannot keep ${name}`,
    );
  });

  it("are checked in a custom form too, and after a harmless name", () => {
    expect(
      errorOfInput({
        schema: z.object({ paidOn: z.string(), apiToken: z.string() }),
        form: "custom",
        keep: ["paidOn", "apiToken"],
      }),
    ).toBe("workflow invoices.invoice: mark-paid cannot keep apiToken");
  });

  it("can leave out a field with such a name, which is then not stored", () => {
    expect(errorOfInput(shown(z.string(), "apiToken"))).toBe("accepted");
  });

  it.each(["paidOn", "method", "tokenId"])("can be %s", (name) => {
    expect(errorOfInput({ ...shown(z.string(), name), keep: [name] })).toBe(
      "accepted",
    );
  });
});
