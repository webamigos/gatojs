import { describe, expect, it } from "vitest";
import {
  currencyUnits,
  formatDecimal,
  formatMoney,
  formatPercent,
} from "@/shared/lib/numbers";

const NOT_DECIMALS = ["", " ", "abc", "1e3", "Infinity", "NaN", "1 500", "1,5"];

describe("formatMoney", () => {
  it.each([
    ["1500.5", "PLN", "pl", "1500,50\u00a0z\u0142"],
    ["12345.5", "PLN", "pl", "12\u00a0345,50\u00a0z\u0142"],
    ["1500.5", "USD", "pl", "1500,50\u00a0USD"],
    ["1500.5", "PLN", "en", "PLN\u00a01,500.50"],
    ["0", "PLN", "pl", "0,00\u00a0z\u0142"],
    ["-1500.5", "USD", "en", "-$1,500.50"],
    ["1500", "JPY", "en", "\u00a51,500"],
    ["1500.5", "KWD", "en", "KWD\u00a01,500.500"],
    ["99999999999999999999.99", "USD", "en", "$99,999,999,999,999,999,999.99"],
    [
      "1500.5",
      "EUR",
      "ar-EG",
      "\u200f\u0661\u066c\u0665\u0660\u0660\u066b\u0665\u0660\u00a0\u20ac",
    ],
  ])("writes %s %s in %s as %j", (amount, currency, locale, expected) => {
    expect(formatMoney(amount, currency, locale)).toBe(expected);
  });

  it.each([
    ["1500.505", "PLN", "pl", "1500,505\u00a0z\u0142"],
    ["1500.5", "JPY", "en", "\u00a51,500.5"],
  ])(
    "does not round %s %s, which has more digits than the currency",
    (amount, currency, locale, expected) => {
      expect(formatMoney(amount, currency, locale)).toBe(expected);
    },
  );

  it.each(NOT_DECIMALS)("throws a RangeError for %j", (amount) => {
    expect(() => formatMoney(amount, "PLN", "pl")).toThrow(RangeError);
  });
});

describe("formatPercent", () => {
  it.each([
    ["7.25", "pl", "7,25%"],
    ["7.25", "de", "7,25\u00a0%"],
    ["7.25", "en", "7.25%"],
    ["100", "en", "100%"],
    ["0", "pl", "0%"],
    ["-7.25", "pl", "-7,25%"],
    ["0.12345", "en", "0.12345%"],
    ["7.25", "ar-EG", "\u0667\u066b\u0662\u0665\u066a\u061c"],
  ])("writes %s percent in %s as %j", (percent, locale, expected) => {
    expect(formatPercent(percent, locale)).toBe(expected);
  });

  it.each(NOT_DECIMALS)("throws a RangeError for %j", (percent) => {
    expect(() => formatPercent(percent, "pl")).toThrow(RangeError);
  });
});

describe("formatDecimal", () => {
  it.each([
    ["12345.6789", "pl", "12\u00a0345,6789"],
    ["12345.6789", "en", "12,345.6789"],
    ["12", "pl", "12"],
    ["99999999999999999999.99", "de", "99.999.999.999.999.999.999,99"],
  ])("writes %s in %s as %j", (value, locale, expected) => {
    expect(formatDecimal(value, locale)).toBe(expected);
  });

  it.each(NOT_DECIMALS)("throws a RangeError for %j", (value) => {
    expect(() => formatDecimal(value, "pl")).toThrow(RangeError);
  });
});

describe("currencyUnits", () => {
  it.each([
    ["PLN", "pl", "z\u0142", "end", 2],
    ["USD", "pl", "USD", "end", 2],
    ["JPY", "pl", "JPY", "end", 0],
    ["PLN", "en", "PLN", "start", 2],
    ["USD", "en", "$", "start", 2],
    ["JPY", "en", "\u00a5", "start", 0],
    ["KWD", "en", "KWD", "start", 3],
    ["CHF", "de-CH", "CHF", "start", 2],
    ["EUR", "ar-EG", "\u20ac", "end", 2],
  ])(
    "shows %s in %s as %s at the %s, with %i digits after the separator",
    (currency, locale, shown, position, fractionDigits) => {
      expect(currencyUnits(currency, locale)).toMatchObject({
        shown,
        position,
        fractionDigits,
      });
    },
  );

  it.each([
    ["PLN", "pl", ["PLN", "z\u0142"]],
    ["USD", "en", ["$", "USD"]],
    ["USD", "pl", ["$", "USD"]],
    ["USD", "fr", ["$", "$US", "USD"]],
    ["CHF", "de-CH", ["CHF"]],
  ])(
    "accepts for %s in %s the code and both symbols, each once: %j",
    (currency, locale, expected) => {
      expect([...currencyUnits(currency, locale).accepted].sort()).toEqual(
        expected,
      );
    },
  );
});
