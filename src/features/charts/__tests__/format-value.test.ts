import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type { ValueFormat } from "../contracts/value-format";
import { formatValue } from "../format-value";

const NUMBER: ValueFormat = { kind: "number" };
const HOURS: ValueFormat = { kind: "number", unit: "h" };
const PERCENT: ValueFormat = { kind: "percent" };
const EUR: ValueFormat = { kind: "money", currency: "EUR" };

describe("formatValue", () => {
  it.each<[string | number, ValueFormat, string, string]>([
    ["1500.5", EUR, "en", "€1,500.50"],
    [1500.5, EUR, "en", "€1,500.50"],
    ["12345.5", EUR, "pl", "12\u00a0345,50\u00a0€"],
    ["-1500.5", EUR, "en", "-€1,500.50"],
    ["1500", { kind: "money", currency: "JPY" }, "en", "¥1,500"],
    [7.25, PERCENT, "en", "7.25%"],
    ["7.25", PERCENT, "pl", "7,25%"],
    [0, PERCENT, "en", "0%"],
    [12345.5, NUMBER, "en", "12,345.5"],
    ["12345.5", NUMBER, "pl", "12\u00a0345,5"],
    [0, NUMBER, "en", "0"],
    [-3, NUMBER, "en", "-3"],
  ])("writes %j as %j in %s as %j", (value, format, locale, expected) => {
    expect(formatValue(value, format, locale)).toBe(expected);
  });

  it.each<[string | number, string, string]>([
    [1200, "en", "1,200\u00a0h"],
    ["12345.5", "pl", "12\u00a0345,5\u00a0h"],
  ])(
    "puts a no-break space between %j and the unit in %s",
    (value, locale, expected) => {
      expect(formatValue(value, HOURS, locale)).toBe(expected);
    },
  );

  it.each<[number, ValueFormat, string]>([
    [0.1 + 0.2, NUMBER, "0.3"],
    [1.1 * 3, EUR, "€3.30"],
    [0.1 + 0.2, PERCENT, "0.3%"],
    [0.1234567890123456, NUMBER, "0.123456789012346"],
    [1234567890123, NUMBER, "1,234,567,890,123"],
    [123456789012345, NUMBER, "123,456,789,012,345"],
    [1.00000000005, NUMBER, "1.00000000005"],
  ])(
    "rounds the number %d in the format %j to 15 significant digits: %s",
    (value, format, expected) => {
      expect(formatValue(value, format, "en")).toBe(expected);
    },
  );

  it("does not round a decimal text", () => {
    expect(formatValue("0.30000000000000004", NUMBER, "en")).toBe(
      "0.30000000000000004",
    );
    expect(formatValue("99999999999999999999.99", EUR, "en")).toBe(
      "€99,999,999,999,999,999,999.99",
    );
  });

  it.each([
    [1e21, "1,000,000,000,000,000,000,000"],
    [1.5e-7, "0.00000015"],
    [-1.5e-7, "-0.00000015"],
  ])("writes %d without an exponent", (value, expected) => {
    expect(formatValue(value, NUMBER, "en")).toBe(expected);
  });

  it.each<[string | number, ValueFormat]>(
    [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      "abc",
      "",
      "1e3",
      "1,5",
      " 5",
      "NaN",
    ].flatMap((value): [string | number, ValueFormat][] => [
      [value, HOURS],
      [value, EUR],
      [value, PERCENT],
    ]),
  )("throws a RangeError for %j in the format %j", (value, format) => {
    expect(() => formatValue(value, format, "en")).toThrow(RangeError);
  });

  test.prop([fc.integer({ min: -99_999_999_999, max: 99_999_999_999 })])(
    "keeps every digit of a whole number",
    (value) => {
      expect(formatValue(value, NUMBER, "en").replaceAll(",", "")).toBe(
        `${value}`,
      );
    },
  );

  test.prop([fc.double({ noNaN: true, noDefaultInfinity: true })])(
    "writes every finite number with digits only",
    (value) => {
      expect(formatValue(value, NUMBER, "en")).toMatch(
        /^-?\d{1,3}(,\d{3})*(\.\d+)?$/,
      );
    },
  );
});
