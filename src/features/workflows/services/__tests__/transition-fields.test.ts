import { describe, expect, it } from "vitest";
import { z } from "zod";
import { paymentInput } from "../../__tests__/paid-invoice-workflow-fixture";
import { transitionFields } from "../transition-fields";

function fieldOf(schema: z.ZodType, field: object = {}) {
  const [described] = transitionFields({
    schema: z.object({ value: schema }),
    fields: { value: { labelKey: "field-value", ...field } },
  } as never);
  return described;
}

describe("transitionFields", () => {
  it("describes a date, a choice and a long text of the payment", () => {
    expect(transitionFields(paymentInput)).toEqual([
      {
        name: "paidOn",
        labelKey: "field-paid-on",
        kind: "date",
        required: true,
      },
      {
        name: "method",
        labelKey: "field-method",
        kind: "choice",
        required: true,
        options: [
          { value: "transfer", labelKey: "method-transfer" },
          { value: "card", labelKey: "method-card" },
        ],
      },
      {
        name: "note",
        labelKey: "field-note",
        kind: "multiline",
        required: false,
        maxLength: 500,
      },
    ]);
  });

  it("gives plain data, because the browser gets it", () => {
    const fields = transitionFields(paymentInput);

    expect(JSON.parse(JSON.stringify(fields))).toEqual(fields);
    expect(fields).toHaveLength(3);
  });

  it("keeps the order of the fields, not the order of the schema", () => {
    expect(
      transitionFields({
        schema: z.object({ first: z.string(), second: z.string() }),
        fields: {
          second: { labelKey: "field-second" },
          first: { labelKey: "field-first" },
        },
      }).map(({ name }: { name: string }) => name),
    ).toEqual(["second", "first"]);
  });

  it.each([
    ["a text", z.string(), "text"],
    ["a whole number", z.int(), "number"],
    ["a number", z.number(), "number"],
    ["a date", z.iso.date(), "date"],
    ["a choice", z.enum(["yes"]), "choice"],
    ["a checkbox", z.boolean(), "checkbox"],
  ])("knows %s", (_what, schema, kind) => {
    const field = kind === "choice" ? { options: { yes: "field-yes" } } : {};

    expect(fieldOf(schema, field)).toMatchObject({ name: "value", kind });
  });

  it("takes the limits of a text from the schema", () => {
    expect(fieldOf(z.string().min(2).max(40))).toEqual({
      name: "value",
      labelKey: "field-value",
      kind: "text",
      required: true,
      minLength: 2,
      maxLength: 40,
    });
  });

  it("takes the limits of a number from the schema, also a zero", () => {
    expect(fieldOf(z.number().min(0).max(100).optional())).toEqual({
      name: "value",
      labelKey: "field-value",
      kind: "number",
      required: false,
      min: 0,
      max: 100,
    });
  });

  it.each([
    ["a text", z.string().nullable(), {}, "text"],
    ["a long text", z.string().nullable(), { multiline: true }, "multiline"],
    ["a number", z.number().nullable(), {}, "number"],
    ["a date", z.iso.date().nullable(), {}, "date"],
    ["a checkbox", z.boolean().nullable(), {}, "checkbox"],
  ])(
    "shows %s that can be null as its own kind, and its key must be sent",
    (_what, schema, field, kind) => {
      expect(fieldOf(schema, field)).toMatchObject({ kind, required: true });
    },
  );

  it("keeps the options and the limits of a field that can be null", () => {
    expect(
      fieldOf(z.enum(["yes", "no"]).nullable(), {
        options: { yes: "field-yes", no: "field-no" },
      }),
    ).toEqual({
      name: "value",
      labelKey: "field-value",
      kind: "choice",
      required: true,
      options: [
        { value: "yes", labelKey: "field-yes" },
        { value: "no", labelKey: "field-no" },
      ],
    });
    expect(fieldOf(z.string().max(40).nullable().optional())).toEqual({
      name: "value",
      labelKey: "field-value",
      kind: "text",
      required: false,
      maxLength: 40,
    });
  });

  it("describes a field whose schema has an id", () => {
    expect(fieldOf(z.string().max(40).meta({ id: "ShortNote" }))).toEqual({
      name: "value",
      labelKey: "field-value",
      kind: "text",
      required: true,
      maxLength: 40,
    });
  });

  it("does not require a field with a default", () => {
    expect(fieldOf(z.string().default("none"))).toMatchObject({
      kind: "text",
      required: false,
    });
  });

  it("describes a text with a fixed pattern as a text without options", () => {
    expect(
      fieldOf(z.templateLiteral(["INV-", z.int()]), { options: {} }),
    ).toEqual({
      name: "value",
      labelKey: "field-value",
      kind: "text",
      required: true,
    });
  });

  it("names a field that the dialog cannot show", () => {
    expect(() =>
      transitionFields({
        schema: z.object({ note: z.string(), lines: z.array(z.string()) }),
        fields: {
          note: { labelKey: "field-note" },
          lines: { labelKey: "field-lines" },
        },
      }),
    ).toThrow('cannot show field lines; use form: "custom"');
  });
});

describe("a field with one fixed text", () => {
  it("is a choice of that one text with its label", () => {
    expect(
      fieldOf(z.literal("yes"), { options: { yes: "field-yes" } }),
    ).toEqual({
      name: "value",
      labelKey: "field-value",
      kind: "choice",
      required: true,
      options: [{ value: "yes", labelKey: "field-yes" }],
    });
  });

  it("is an optional choice when it may be left out", () => {
    expect(
      fieldOf(z.literal("yes").optional(), { options: { yes: "field-yes" } }),
    ).toEqual({
      name: "value",
      labelKey: "field-value",
      kind: "choice",
      required: false,
      options: [{ value: "yes", labelKey: "field-yes" }],
    });
  });

  it.each([
    ["a number", z.literal(1), {}],
    ["yes", z.literal(true), {}],
    ["a text without a label", z.literal("yes"), {}],
  ])("is refused for %s", (_what, schema, field) => {
    expect(() => fieldOf(schema, field)).toThrow(
      'cannot show field value; use form: "custom"',
    );
  });
});

describe("a choice of texts that are not known when it is written", () => {
  it.each([
    ["two texts", z.enum(["transfer", "card"] as string[])],
    ["no texts", z.enum([] as string[])],
  ])("is refused, because its options have no labels: %s", (_what, schema) => {
    expect(() => fieldOf(schema)).toThrow(
      'cannot show field value; use form: "custom"',
    );
  });
});
