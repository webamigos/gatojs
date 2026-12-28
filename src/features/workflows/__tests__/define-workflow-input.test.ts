import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { isRedactedKey } from "@/shared/lib/redaction/sensitive-keys";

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
    ["a choice of numbers", z.literal([1, 2])],
    ["a choice of yes and no", z.literal([true, false])],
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

describe("a field with one fixed value", () => {
  it("is accepted for a text with its label", () => {
    expect(
      errorOfInput(
        shown(z.literal("yes"), "value", { options: { yes: "field-yes" } }),
      ),
    ).toBe("accepted");
  });

  it.each([
    ["a number", z.literal(1), {}],
    ["yes", z.literal(true), {}],
    ["a text without a label", z.literal("yes"), {}],
  ])("is refused for %s", (_what, schema, field) => {
    expect(errorOfInput(shown(schema, "confirmed", field))).toBe(
      'workflow invoices.invoice: mark-paid cannot show field confirmed; use form: "custom"',
    );
  });
});

describe("a choice of texts that are not known when it is written", () => {
  it.each([
    ["two texts", z.enum(["transfer", "card"] as string[])],
    ["no texts", z.enum([] as string[])],
  ])("is refused, because its options have no labels: %s", (_what, schema) => {
    expect(errorOfInput(shown(schema, "method"))).toBe(
      'workflow invoices.invoice: mark-paid cannot show field method; use form: "custom"',
    );
  });
});

describe("a default of the schema", () => {
  it.each([
    ["a text", z.string().default("none"), {}],
    ["an empty text", z.string().default(""), {}],
    ["a number", z.number().default(0), {}],
    ["a checkbox", z.boolean().default(true), {}],
    ["a checkbox that starts empty anyway", z.boolean().default(false), {}],
    [
      "a choice",
      z.enum(["transfer", "card"]).default("transfer"),
      { options: { transfer: "t", card: "c" } },
    ],
    ["a value before the rules", z.string().trim().prefault("none"), {}],
    ["an optional field", z.string().default("none").optional(), {}],
    ["a default of an optional field", z.string().optional().default("a"), {}],
    ["a field that can be null", z.string().default("none").nullable(), {}],
    ["null as the default", z.string().nullable().default(null), {}],
    [
      "a value before the rules of an optional field",
      z.string().prefault("none").optional(),
      {},
    ],
    [
      "a value before the rules of a field that can be null",
      z.string().prefault("none").nullable(),
      {},
    ],
    [
      "a default that is made at the time of the change",
      z.iso.date().default(() => "2027-03-05"),
      {},
    ],
    ["the start of a pipe", z.string().default("a").pipe(z.string()), {}],
    [
      "the end of a pipe",
      z.string().optional().pipe(z.string().default("a")),
      {},
    ],
    [
      "a value that is transformed",
      z
        .string()
        .default("a")
        .transform((text) => text.trim()),
      {},
    ],
    [
      "the first part of a union",
      z.union([z.string().default("a"), z.null()]),
      {},
    ],
    [
      "the last part of a union",
      z.union([z.null(), z.string().default("a")]),
      {},
    ],
  ])(
    "is refused for %s, because the person would not see it",
    (_what, schema, field) => {
      expect(errorOfInput(shown(schema, "method", field))).toBe(
        'workflow invoices.invoice: mark-paid cannot use the default of field method, because the dialog does not show it; use form: "custom"',
      );
    },
  );

  it("is named also when it is not of the first field", () => {
    expect(
      errorOfInput({
        schema: z.object({ note: z.string(), fee: z.number().default(1) }),
        fields: { note: { labelKey: "field" }, fee: { labelKey: "field" } },
      }),
    ).toBe(
      'workflow invoices.invoice: mark-paid cannot use the default of field fee, because the dialog does not show it; use form: "custom"',
    );
  });

  it("is accepted in a custom form, which can show it", () => {
    expect(
      errorOfInput({
        schema: z.object({
          method: z.enum(["transfer", "card"]).default("transfer"),
          note: z.string().prefault("none").optional(),
        }),
        form: "custom",
      }),
    ).toBe("accepted");
  });

  it("is not seen in a field that is called default", () => {
    expect(errorOfInput(shown(z.string().optional(), "default"))).toBe(
      "accepted",
    );
  });
});

describe("a fallback of the schema", () => {
  it.each([
    ["a text", z.string().catch("none"), {}],
    ["a number", z.number().catch(0), {}],
    ["a checkbox", z.boolean().catch(false), {}],
    [
      "a choice",
      z.enum(["transfer", "card"]).catch("transfer"),
      { options: { transfer: "t", card: "c" } },
    ],
    ["an optional field", z.string().catch("none").optional(), {}],
    ["a fallback of an optional field", z.string().optional().catch("a"), {}],
    ["a field that can be null", z.string().catch("none").nullable(), {}],
    [
      "a fallback that is made at the time of the change",
      z.iso.date().catch(() => "2027-03-05"),
      {},
    ],
    ["the start of a pipe", z.string().catch("a").pipe(z.string()), {}],
    ["the end of a pipe", z.string().pipe(z.string().catch("a")), {}],
    ["a part of a union", z.union([z.null(), z.string().catch("a")]), {}],
  ])(
    "is refused for %s, because it would replace what the person entered",
    (_what, schema, field) => {
      expect(errorOfInput(shown(schema, "method", field))).toBe(
        'workflow invoices.invoice: mark-paid cannot use the fallback of field method, because the dialog does not show it; use form: "custom"',
      );
    },
  );

  it("is named also when it is not of the first field", () => {
    expect(
      errorOfInput({
        schema: z.object({ note: z.string(), fee: z.number().catch(1) }),
        fields: { note: { labelKey: "field" }, fee: { labelKey: "field" } },
      }),
    ).toBe(
      'workflow invoices.invoice: mark-paid cannot use the fallback of field fee, because the dialog does not show it; use form: "custom"',
    );
  });

  it("is accepted in a custom form", () => {
    expect(
      errorOfInput({
        schema: z.object({
          method: z.enum(["transfer", "card"]).catch("transfer"),
          note: z.string().catch("none").optional(),
        }),
        form: "custom",
      }),
    ).toBe("accepted");
  });
});

describe("a pipe, a transform and a union without a default", () => {
  it.each([
    ["a pipe", z.string().pipe(z.string().max(5))],
    ["a transform", z.string().transform((text) => text.trim())],
    ["a union with null", z.union([z.string(), z.null()])],
  ])("are accepted: %s", (_what, schema) => {
    expect(errorOfInput(shown(schema, "method"))).toBe("accepted");
  });
});

const SECRET = "the name looks like a secret; rename the field";

function errorOfKept(value: z.ZodType, name = "payment"): string {
  return errorOfInput({
    schema: z.object({ [name]: value }),
    form: "custom",
    keep: [name],
  });
}

describe("the kept values", () => {
  it.each([
    "apiToken",
    "password",
    "cardPwd",
    "client_secret",
    "accessKey",
    "backupCodes",
    "apitoken",
    "dbPass",
    "userpass",
    "passphrase",
    "sessionToken",
    "passportToken",
    "passportKey",
    "passedSecret",
    "secretaryPassword",
  ])("cannot be %s, which looks like a secret", (name) => {
    expect(errorOfInput({ ...shown(z.string(), name), keep: [name] })).toBe(
      `workflow invoices.invoice: mark-paid cannot keep ${name}: ${SECRET}`,
    );
  });

  it("are checked in a custom form too, and after a harmless name", () => {
    expect(
      errorOfInput({
        schema: z.object({ paidOn: z.string(), apiToken: z.string() }),
        form: "custom",
        keep: ["paidOn", "apiToken"],
      }),
    ).toBe(
      `workflow invoices.invoice: mark-paid cannot keep apiToken: ${SECRET}`,
    );
  });

  it("can leave out a field with such a name, which is then not stored", () => {
    expect(errorOfInput(shown(z.string(), "apiToken"))).toBe("accepted");
  });

  it.each([
    "paidOn",
    "method",
    "tokenId",
    "inspectionPassed",
    "inspection_passed",
    "passed",
    "passportNumber",
    "passengers",
    "passengerName",
    "secretary",
  ])("can be %s", (name) => {
    expect(errorOfInput({ ...shown(z.string(), name), keep: [name] })).toBe(
      "accepted",
    );
  });

  it("have their own rule: a log still hides inspectionPassed", () => {
    expect(isRedactedKey("inspectionPassed")).toBe(true);
  });
});

const treeWithout = z.object({
  name: z.string(),
  get children() {
    return z.array(treeWithout);
  },
});

const treeWith = z.object({
  apiToken: z.string(),
  get children() {
    return z.array(treeWith);
  },
});

const withToken = z.object({ net: z.int(), apiToken: z.string() });

describe("a name inside a kept object or list", () => {
  it.each([
    ["an object", withToken, "payment.apiToken"],
    ["an optional object", withToken.optional(), "payment.apiToken"],
    ["an object that can be null", withToken.nullable(), "payment.apiToken"],
    ["a list", z.array(withToken), "payment.apiToken"],
    ["a pair", z.tuple([z.string(), withToken]), "payment.apiToken"],
    ["a map", z.record(z.string(), withToken), "payment.apiToken"],
    [
      "one of two objects",
      z.union([z.object({ net: z.int() }), withToken]),
      "payment.apiToken",
    ],
    [
      "an object in two parts",
      z.intersection(z.object({ net: z.int() }), withToken),
      "payment.apiToken",
    ],
    [
      "a list in an object",
      z.object({ lines: z.array(z.object({ card: withToken })) }),
      "payment.lines.card.apiToken",
    ],
    ["a schema with an id", withToken.meta({ id: "Card" }), "payment.apiToken"],
    ["an object that contains itself", treeWith, "payment.apiToken"],
    [
      "an object that is transformed",
      withToken.transform((card) => card),
      "payment.apiToken",
    ],
    [
      "the result of a transform",
      z
        .string()
        .transform((apiToken) => ({ net: 1, apiToken }))
        .pipe(withToken),
      "payment.apiToken",
    ],
  ])("is refused with its path in %s", (_what, value, path) => {
    expect(errorOfKept(value)).toBe(
      `workflow invoices.invoice: mark-paid cannot keep ${path}: ${SECRET}`,
    );
  });

  it.each([
    ["a list of lines", z.array(z.object({ net: z.int() }))],
    ["an ordinary name", z.object({ inspectionPassed: z.boolean() })],
    ["an object that contains itself", treeWithout],
    ["a date object", z.object({ paidOn: z.date() })],
    ["a rule about the text", z.object({ note: z.literal("password") })],
  ])("is accepted in %s without a secret", (_what, value) => {
    expect(errorOfKept(value)).toBe("accepted");
  });

  it("is accepted when the object is not kept", () => {
    expect(
      errorOfInput({
        schema: z.object({ paidOn: z.string(), payment: withToken }),
        form: "custom",
        keep: ["paidOn"],
      }),
    ).toBe("accepted");
  });
});

describe("a field whose schema has an id", () => {
  it("is shown like any other", () => {
    expect(errorOfInput(shown(z.string().meta({ id: "Note" })))).toBe(
      "accepted",
    );
  });

  it("can share the id with another field", () => {
    expect(
      errorOfInput({
        schema: z.object({
          first: z.string().meta({ id: "SharedNote" }),
          second: z.string().max(5).meta({ id: "SharedNote" }),
        }),
        fields: {
          first: { labelKey: "field" },
          second: { labelKey: "field" },
        },
      }),
    ).toBe("accepted");
  });
});
