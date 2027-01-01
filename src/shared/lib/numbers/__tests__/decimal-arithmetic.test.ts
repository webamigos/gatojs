import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  addDecimals,
  divideDecimals,
  multiplyDecimals,
  percentOf,
  roundDecimal,
  subtractDecimals,
} from "@/shared/lib/numbers";

const NORMALIZED = /^(?!-0$)-?(0|[1-9][0-9]*)(\.[0-9]*[1-9])?$/;
const COMPARED_DIGITS = 50;

const decimalText = fc
  .tuple(
    fc.constantFrom("", "-"),
    fc.stringMatching(/^(0|[1-9][0-9]{0,24})$/),
    fc.stringMatching(/^(\.[0-9]{0,23}[1-9])?$/),
  )
  .map(([sign, integer, fraction]) => `${sign}${integer}${fraction}`)
  .filter((text) => text !== "-0");
const divisorText = decimalText.filter((text) => text !== "0");
const digitCount = fc.integer({ min: 0, max: 20 });

function scaled(text: string, digits: number): bigint {
  const [integer, fraction = ""] = text.split(".");
  return BigInt(`${integer}${fraction.padEnd(digits, "0")}`);
}

function distance(left: bigint, right: bigint): bigint {
  return left > right ? left - right : right - left;
}

function fractionLength(text: string): number {
  return (text.split(".")[1] ?? "").length;
}

describe("addDecimals", () => {
  it.each([
    [[], "0"],
    [["-0"], "0"],
    [["007.50"], "7.5"],
    [["0.1", "0.2"], "0.3"],
    [["1.25", "1.25"], "2.5"],
    [["0.5", "9.50"], "10"],
    [["-1.5", "1.50"], "0"],
    [["-1", "0.999"], "-0.001"],
    [["100", "0.01", "-50.5", "3"], "52.51"],
    [
      ["9999999999999999999999999999999999999999", "1"],
      "10000000000000000000000000000000000000000",
    ],
    [
      ["1234567890123456789012345678901234567890.1", "0.02"],
      "1234567890123456789012345678901234567890.12",
    ],
  ])("adds %j and gives %s", (values, expected) => {
    expect(addDecimals(...values)).toBe(expected);
  });
});

describe("subtractDecimals", () => {
  it.each([
    ["1", "0.9", "0.1"],
    ["0.9", "1", "-0.1"],
    ["2.50", "0", "2.5"],
    ["0", "-0", "0"],
    ["-1.5", "-1.50", "0"],
    ["1", "-0.25", "1.25"],
    [
      "1000000000000000000000000000000000000000",
      "0.01",
      "999999999999999999999999999999999999999.99",
    ],
  ])("takes from %s the number %s and gives %s", (a, b, expected) => {
    expect(subtractDecimals(a, b)).toBe(expected);
  });
});

describe("multiplyDecimals", () => {
  it.each([
    ["19.99", "3", "59.97"],
    ["0.1", "0.2", "0.02"],
    ["2.5", "4", "10"],
    ["-1.5", "0.5", "-0.75"],
    ["-1.5", "-0.5", "0.75"],
    ["-1.5", "0.00", "0"],
    ["0.0000000001", "0.00000000005", "0.000000000000000000005"],
    [
      "1234567890123456789012345678901234567890.25",
      "2",
      "2469135780246913578024691357802469135780.5",
    ],
  ])("multiplies %s by %s and gives exactly %s", (a, b, expected) => {
    expect(multiplyDecimals(a, b)).toBe(expected);
  });
});

describe("percentOf", () => {
  it.each([
    ["84.42", "23", "19.4166"],
    ["19.99", "103.5", "20.68965"],
    ["10000", "50", "5000"],
    ["0.01", "0.01", "0.000001"],
    ["-50", "10", "-5"],
    ["100", "-25", "-25"],
    ["-50", "0", "0"],
    [
      "2469135780246913578024691357802469135780",
      "50",
      "1234567890123456789012345678901234567890",
    ],
  ])("of %s, %s percent is exactly %s", (amount, percent, expected) => {
    expect(percentOf(amount, percent)).toBe(expected);
  });
});

describe("roundDecimal", () => {
  it.each([
    ["2.345", 2, "2.35"],
    ["-2.345", 2, "-2.35"],
    ["2.3449", 2, "2.34"],
    ["-2.3449", 2, "-2.34"],
    ["-2.346", 2, "-2.35"],
    ["0.5", 0, "1"],
    ["2.5", 0, "3"],
    ["-0.5", 0, "-1"],
    ["-2.5", 0, "-3"],
    ["0.49", 0, "0"],
    ["0.449", 1, "0.4"],
    ["-0.004", 2, "0"],
    ["-0", 2, "0"],
    ["9.995", 2, "10"],
    ["1250", 0, "1250"],
    ["007.50", 2, "7.5"],
    ["1.2", 20, "1.2"],
    ["0.000000000000000000005", 20, "0.00000000000000000001"],
    [
      "1234567890123456789012345678901234567890.005",
      2,
      "1234567890123456789012345678901234567890.01",
    ],
  ])("rounds %s to %i digits and gives %s", (value, digits, expected) => {
    expect(roundDecimal(value, digits)).toBe(expected);
  });
});

describe("divideDecimals", () => {
  it.each([
    ["1", "3", 4, "0.3333"],
    ["1", "3", 0, "0"],
    ["2", "3", 0, "1"],
    ["-2", "3", 2, "-0.67"],
    ["2", "-3", 2, "-0.67"],
    ["-2", "-3", 2, "0.67"],
    ["5", "8", 2, "0.63"],
    ["-5", "8", 2, "-0.63"],
    ["5", "-8", 2, "-0.63"],
    ["0.449", "1", 1, "0.4"],
    ["0.1", "0.003", 2, "33.33"],
    ["1", "0.00004", 0, "25000"],
    ["10", "4", 2, "2.5"],
    ["-1", "1000", 2, "0"],
    ["0", "-5", 2, "0"],
    ["2", "3", 20, "0.66666666666666666667"],
    [
      "2469135780246913578024691357802469135780",
      "2",
      2,
      "1234567890123456789012345678901234567890",
    ],
  ])("divides %s by %s to %i digits and gives %s", (a, b, digits, expected) => {
    expect(divideDecimals(a, b, digits)).toBe(expected);
  });

  it.each(["0", "0.00", "-0"])("throws a RangeError for %s below", (zero) => {
    const divisionByZero = new RangeError("Division by zero");

    expect(() => divideDecimals("1", zero, 2)).toThrow(RangeError);
    expect(() => divideDecimals("1", zero, 2)).toThrow(divisionByZero);
    expect(() => divideDecimals("0", zero, 2)).toThrow(RangeError);
    expect(() => divideDecimals("0", zero, 2)).toThrow(divisionByZero);
  });
});

describe.each([
  [-1, "Digits must be a whole number from 0 to 20: -1"],
  [1.5, "Digits must be a whole number from 0 to 20: 1.5"],
  [21, "Digits must be a whole number from 0 to 20: 21"],
  [Number.NaN, "Digits must be a whole number from 0 to 20: NaN"],
  [
    Number.POSITIVE_INFINITY,
    "Digits must be a whole number from 0 to 20: Infinity",
  ],
])("%d digits", (digits, message) => {
  it("are refused with a RangeError that names them", () => {
    const wrongDigits = new RangeError(message);

    expect(() => roundDecimal("1", digits)).toThrow(RangeError);
    expect(() => roundDecimal("1", digits)).toThrow(wrongDigits);
    expect(() => divideDecimals("1", "2", digits)).toThrow(RangeError);
    expect(() => divideDecimals("1", "2", digits)).toThrow(wrongDigits);
  });
});

describe.each<[string, (text: string) => string]>([
  ["the only value of addDecimals", (text) => addDecimals(text)],
  ["the first value of addDecimals", (text) => addDecimals(text, "1")],
  ["the last value of addDecimals", (text) => addDecimals("1", "2", text)],
  [
    "the first value of subtractDecimals",
    (text) => subtractDecimals(text, "1"),
  ],
  [
    "the second value of subtractDecimals",
    (text) => subtractDecimals("1", text),
  ],
  [
    "the first value of multiplyDecimals",
    (text) => multiplyDecimals(text, "0"),
  ],
  [
    "the second value of multiplyDecimals",
    (text) => multiplyDecimals("0", text),
  ],
  ["the amount of percentOf", (text) => percentOf(text, "0")],
  ["the percent of percentOf", (text) => percentOf("0", text)],
  ["the value of roundDecimal", (text) => roundDecimal(text, 2)],
  ["the first value of divideDecimals", (text) => divideDecimals(text, "1", 2)],
  [
    "the second value of divideDecimals",
    (text) => divideDecimals("0", text, 2),
  ],
])("%s", (_label, calculate) => {
  it.each(["", "abc", "1,5", "1e3", "NaN", " 1", "+1", "--1", "1.", ".5"])(
    "is refused with a RangeError that names the text %j",
    (text) => {
      expect(() => calculate(text)).toThrow(RangeError);
      expect(() => calculate(text)).toThrow(
        expect.objectContaining({ message: expect.stringContaining(text) }),
      );
    },
  );
});

describe("for any decimals", () => {
  test.prop([decimalText, decimalText])("a + b - b is a", (a, b) => {
    expect(subtractDecimals(addDecimals(a, b), b)).toBe(a);
  });

  test.prop([decimalText, decimalText])("a + b is b + a", (a, b) => {
    expect(addDecimals(a, b)).toBe(addDecimals(b, a));
  });

  test.prop([decimalText, decimalText, decimalText])(
    "a × (b + c) is a × b + a × c",
    (a, b, c) => {
      expect(multiplyDecimals(a, addDecimals(b, c))).toBe(
        addDecimals(multiplyDecimals(a, b), multiplyDecimals(a, c)),
      );
    },
  );

  test.prop([decimalText, digitCount])(
    "rounding again to the same digits changes nothing",
    (value, digits) => {
      const rounded = roundDecimal(value, digits);

      expect(roundDecimal(rounded, digits)).toBe(rounded);
    },
  );

  test.prop([decimalText, digitCount])(
    "a rounded value is normalized, has no more digits than asked and is at most half of the last digit away",
    (value, digits) => {
      const rounded = roundDecimal(value, digits);
      const error = distance(
        scaled(rounded, COMPARED_DIGITS),
        scaled(value, COMPARED_DIGITS),
      );

      expect(rounded).toMatch(NORMALIZED);
      expect(fractionLength(rounded)).toBeLessThanOrEqual(digits);
      expect(error * BigInt(2) <= scaled("1", COMPARED_DIGITS - digits)).toBe(
        true,
      );
    },
  );

  test.prop([decimalText, divisorText, digitCount])(
    "a quotient is normalized, has no more digits than asked and is at most half of the last digit away",
    (a, b, digits) => {
      const quotient = divideDecimals(a, b, digits);
      const divisor = scaled(b, COMPARED_DIGITS);
      const error = distance(
        scaled(quotient, digits) * divisor,
        scaled(a, COMPARED_DIGITS + digits),
      );

      expect(quotient).toMatch(NORMALIZED);
      expect(fractionLength(quotient)).toBeLessThanOrEqual(digits);
      expect(error * BigInt(2) <= distance(divisor, BigInt(0))).toBe(true);
    },
  );
});
