import { describe, expect, it } from "vitest";
import { axisValueFormatter } from "../axis-value";
import type { ValueFormat } from "../contracts/value-format";

describe("axisValueFormatter", () => {
  it.each<[number, ValueFormat, string, string]>([
    [1500, { kind: "number" }, "en", "1.5K"],
    [12345678, { kind: "number" }, "en", "12.3M"],
    [0.0125, { kind: "number" }, "en", "0.0125"],
    [1200, { kind: "number", unit: "h" }, "en", "1.2K"],
    [2500, { kind: "money", currency: "EUR" }, "en", "\u20ac2.5K"],
    [12.5, { kind: "percent" }, "en", "12.5%"],
    [2500000, { kind: "number" }, "pl", "2,5\u00a0mln"],
  ])("writes %d in %j for %s as %s", (value, format, locale, expected) => {
    expect(axisValueFormatter(format, locale)(value)).toBe(expected);
  });
});
