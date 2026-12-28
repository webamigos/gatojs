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

  it("does not require a field with a default", () => {
    expect(fieldOf(z.string().default("none"))).toMatchObject({
      kind: "text",
      required: false,
    });
  });
});
