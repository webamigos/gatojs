import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { compareDecimals, isDecimal } from "@/shared/lib/numbers";

describe("isDecimal", () => {
  it.each(["0", "7", "1500.5", "-12.5", "0.05", "99999999999999999999.99"])(
    "is true for %j",
    (value) => {
      expect(isDecimal(value)).toBe(true);
    },
  );

  it.each([
    "",
    " ",
    "-",
    ".",
    ".5",
    "5.",
    "+5",
    "--5",
    "1e3",
    "1,5",
    "1.5.5",
    "1 500",
    " 5",
    "5 ",
    "5\n",
    "0x10",
    "Infinity",
    "NaN",
    "abc",
    "5a",
    "a5",
    "\u221212",
    "\u0661\u0665",
  ])("is false for %j", (value) => {
    expect(isDecimal(value)).toBe(false);
  });
});

describe("compareDecimals", () => {
  it.each([
    ["0.1", "0.10", 0],
    ["-0", "0", 0],
    ["-0.00", "0", 0],
    ["007", "7", 0],
    ["1500.5", "1500.5", 0],
    ["99999999999999999999.98", "99999999999999999999.99", -1],
    ["99999999999999999999.99", "99999999999999999999.98", 1],
    ["9007199254740993", "9007199254740992", 1],
    ["-2", "-1", -1],
    ["-1", "-2", 1],
    ["-10", "-9", -1],
    ["-1.5", "-1.45", -1],
    ["-10", "9", -1],
    ["9", "-10", 1],
    ["10", "9", 1],
    ["9", "10", -1],
    ["1.5", "1.45", 1],
    ["1.45", "1.5", -1],
    ["1", "1.01", -1],
    ["0.9", "0.10", 1],
    ["-0.5", "0.4", -1],
    ["0", "-0.01", 1],
  ])("compares %s with %s and gives %i", (left, right, expected) => {
    expect(compareDecimals(left, right) === expected).toBe(true);
  });

  it.each([
    ["abc", "1"],
    ["1", "abc"],
    ["", "1"],
    ["1", ""],
    ["1e3", "1"],
    ["1", "1,5"],
    ["abc", "abc"],
  ])("throws a RangeError for %j and %j", (left, right) => {
    expect(() => compareDecimals(left, right)).toThrow(RangeError);
  });

  test.prop([fc.bigInt(), fc.bigInt()])(
    "puts whole numbers of any length in the order that BigInt has",
    (left, right) => {
      const order = compareDecimals(String(left), String(right));

      expect(order < 0).toBe(left < right);
      expect(order > 0).toBe(left > right);
    },
  );
});
