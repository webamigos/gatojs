import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import * as numbers from "@/shared/lib/numbers";
import {
  decimalSchema,
  optionalDecimalSchema,
} from "@/shared/lib/numbers/decimal-schemas";

const AMOUNT = { integerDigits: 10, fractionDigits: 2 };

describe("decimalSchema", () => {
  it.each(["1500.5", "0", "0.01", "9999999999.99"])("accepts %j", (value) => {
    expect(decimalSchema(AMOUNT).parse(value)).toBe(value);
  });

  it.each([
    ["an empty text", ""],
    ["letters", "abc"],
    ["three digits after the dot", "1500.505"],
    ["three digits after the dot also when the last are zeros", "1.500"],
    ["eleven digits before the dot", "10000000000"],
    ["a negative number", "-1"],
    ["the smallest negative amount", "-0.01"],
    ["an exponent", "1e3"],
    ["a space inside", "1 500"],
    ["spaces around", " 1500 "],
    ["a comma", "1500,50"],
    ["a dot without digits after it", "1500."],
    ["a dot without digits before it", ".5"],
    ["a plus", "+5"],
    ["Infinity", "Infinity"],
    ["a number", 1500],
    ["null", null],
    ["undefined", undefined],
    ["a list", ["1500"]],
  ])("refuses %s", (_label, value) => {
    expect(decimalSchema(AMOUNT).safeParse(value).success).toBe(false);
  });

  it.each([
    ["1500.50", "1500.5"],
    ["1500.00", "1500"],
    ["0.00", "0"],
    ["007", "7"],
    ["-0", "0"],
    ["-0.00", "0"],
    ["100", "100"],
    ["000000000000007", "7"],
  ])("gives %j in the one form of a number: %j", (value, expected) => {
    expect(decimalSchema(AMOUNT).parse(value)).toBe(expected);
    expect(optionalDecimalSchema(AMOUNT).parse(value)).toBe(expected);
  });

  it("gives a negative number in the one form", () => {
    expect(decimalSchema({ ...AMOUNT, min: "-10" }).parse("-07.50")).toBe(
      "-7.5",
    );
  });

  it.each(["1.500 ", "1.505 ", "1500.500 ", " 1.5", "1.5\n"])(
    "refuses %j also with enough digits, because it never trims",
    (value) => {
      const rules = { integerDigits: 10, fractionDigits: 3 };

      expect(decimalSchema(rules).safeParse(value).success).toBe(false);
      expect(optionalDecimalSchema(rules).safeParse(value).success).toBe(false);
    },
  );

  it("does not count the zero before the dot as a digit", () => {
    const schema = decimalSchema({ integerDigits: 0, fractionDigits: 2 });

    expect(schema.parse("0.5")).toBe("0.5");
    expect(schema.safeParse("1").success).toBe(false);
  });

  it.each([
    ["-1.505", "too many digits and under the lowest value"],
    ["-10000000000.505", "every rule broken"],
    ["abc", "not a number"],
  ])("reports only the first problem of %j: %s", (value) => {
    const { error } = decimalSchema(AMOUNT).safeParse(value);

    expect(error?.issues).toHaveLength(1);
  });

  it("reports a text that is not a number and does not throw with limits", () => {
    const schema = decimalSchema({ ...AMOUNT, min: "1", max: "100" });

    expect(schema.safeParse("abc").success).toBe(false);
    expect(schema.safeParse("").success).toBe(false);
  });

  it.each([
    ["the lowest value", { min: "-5" }, "-5", true],
    ["a value under the lowest", { min: "-5" }, "-5.01", false],
    ["zero under a positive lowest", { min: "0.01" }, "0", false],
    ["a positive lowest", { min: "0.01" }, "0.01", true],
    ["the highest value", { max: "100" }, "100", true],
    ["a value over the highest", { max: "100" }, "100.01", false],
    ["a value that only as a text is lower", { max: "100" }, "20", true],
    ["a negative value with only a highest", { max: "100" }, "-1", false],
  ])("checks the limits for %s", (_label, limits, value, isAccepted) => {
    expect(
      decimalSchema({ ...AMOUNT, ...limits }).safeParse(value).success,
    ).toBe(isAccepted);
  });

  it.each([
    [{ max: "99999999999999999999.98" }, "99999999999999999999.98", true],
    [{ max: "99999999999999999999.98" }, "99999999999999999999.99", false],
    [{ min: "99999999999999999999.98" }, "99999999999999999999.98", true],
    [{ min: "99999999999999999999.98" }, "99999999999999999999.97", false],
  ])(
    "compares long numbers exactly: %j and %s gives %s",
    (limits, value, isAccepted) => {
      const schema = decimalSchema({
        integerDigits: 20,
        fractionDigits: 2,
        ...limits,
      });

      expect(schema.safeParse(value).success).toBe(isAccepted);
    },
  );

  it.each([
    ["-9999999999.99", true],
    ["-10000000000", false],
    ["-1.505", false],
  ])("counts the digits of a negative number: %s gives %s", (value, isOk) => {
    const schema = decimalSchema({ ...AMOUNT, min: "-99999999999" });

    expect(schema.safeParse(value).success).toBe(isOk);
  });

  it("without digits after the dot accepts only whole numbers", () => {
    const schema = decimalSchema({ integerDigits: 3, fractionDigits: 0 });

    expect(schema.safeParse("999").success).toBe(true);
    expect(schema.safeParse("1000").success).toBe(false);
    expect(schema.safeParse("9.5").success).toBe(false);
  });

  it.each(["input", "output"] as const)(
    "is a string in the JSON Schema of the %s",
    (io) => {
      expect(z.toJSONSchema(decimalSchema(AMOUNT), { io })).toMatchObject({
        type: "string",
      });
    },
  );

  it("takes a string and gives a string", () => {
    type Schema = ReturnType<typeof decimalSchema>;

    expectTypeOf<z.input<Schema>>().toEqualTypeOf<string>();
    expectTypeOf<z.output<Schema>>().toEqualTypeOf<string>();
  });
});

describe("optionalDecimalSchema", () => {
  it("turns an empty text into null and not into zero", () => {
    expect(optionalDecimalSchema(AMOUNT).parse("")).toBeNull();
  });

  it("turns an empty text into null also when zero is out of the range", () => {
    expect(optionalDecimalSchema({ ...AMOUNT, min: "1" }).parse("")).toBeNull();
  });

  it.each(["1500.5", "0"])("keeps %j", (value) => {
    expect(optionalDecimalSchema(AMOUNT).parse(value)).toBe(value);
  });

  it.each([
    ["a space", " "],
    ["letters", "abc"],
    ["a negative number", "-1"],
    ["three digits after the dot", "1500.505"],
    ["eleven digits before the dot", "10000000000"],
    ["a value over the highest", "100000.01"],
    ["null", null],
    ["undefined", undefined],
    ["a number", 1500],
  ])("refuses %s", (_label, value) => {
    const schema = optionalDecimalSchema({ ...AMOUNT, max: "100000" });

    expect(schema.safeParse(value).success).toBe(false);
  });

  it("takes a string and gives a string or null", () => {
    type Schema = ReturnType<typeof optionalDecimalSchema>;

    expectTypeOf<z.input<Schema>>().toEqualTypeOf<string>();
    expectTypeOf<z.output<Schema>>().toEqualTypeOf<string | null>();
  });
});

describe("the index of the numbers directory", () => {
  it("does not export the schemas, so client pages do not load zod", () => {
    expect(numbers).not.toHaveProperty("decimalSchema");
    expect(numbers).not.toHaveProperty("optionalDecimalSchema");
  });
});
