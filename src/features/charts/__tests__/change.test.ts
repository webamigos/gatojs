import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { changeBetween, type Change } from "../change";
import type { ChartValue } from "../contracts/chart-value";

const none: Change = { kind: "none" };
const same: Change = { kind: "same" };
const up = (percent: string): Change => ({ kind: "up", percent });
const down = (percent: string): Change => ({ kind: "down", percent });

describe("changeBetween", () => {
  it.each<[ChartValue, ChartValue, Change]>([
    [120, 100, up("20")],
    ["80", "100", down("20")],
    [100, 100, same],
    ["0.10", "0.1", same],
    [5, 0, none],
    [5, null, none],
    [null, 5, none],
    [0, 5, down("100")],
    [1, 3, down("66.7")],
    [100.04, 100, same],
    [-50, -100, up("50")],
    [50, -100, up("150")],
  ])("from the plan: %j against %j is %j", (current, previous, expected) => {
    expect(changeBetween(current, previous)).toEqual(expected);
  });

  it.each<[ChartValue, ChartValue, Change]>([
    ["120", 100, up("20")],
    [80, "100", down("20")],
    ["9", "10", down("10")],
    [102.5, 100, up("2.5")],
    [4, 3, up("33.3")],
    [-150, -100, down("50")],
    [-50, 100, down("150")],
    ["0.3", 0.1 + 0.2, same],
    [99.96, 100, same],
  ])("%j against %j is %j", (current, previous, expected) => {
    expect(changeBetween(current, previous)).toEqual(expected);
  });

  it.each<[ChartValue, ChartValue, Change]>([
    ["100.05", "100", up("0.1")],
    [100.05, 100, up("0.1")],
    ["99.95", "100", down("0.1")],
    ["100.25", "100", up("0.3")],
    ["99.75", "100", down("0.3")],
    ["-99.75", "-100", up("0.3")],
    ["-100.25", "-100", down("0.3")],
    ["100.0499999999", "100", same],
  ])(
    "rounds half away from zero: %j against %j is %j",
    (current, previous, expected) => {
      expect(changeBetween(current, previous)).toEqual(expected);
    },
  );

  it.each<[ChartValue, ChartValue]>([
    [0, 0],
    [null, null],
    [null, 0],
    ["5", "0.00"],
    [5, "-0"],
    [5, -0],
  ])("has nothing to compare for %j against %j", (current, previous) => {
    expect(changeBetween(current, previous)).toEqual(none);
  });

  it("counts long decimal texts exactly", () => {
    expect(
      changeBetween("30000000000000000000.03", "20000000000000000000.02"),
    ).toEqual(up("50"));
    expect(changeBetween("10000000000000000000000000", "1")).toEqual(
      up("999999999999999999999999900"),
    );
  });

  it.each<[ChartValue, ChartValue]>([
    ["abc", "5"],
    ["5", "abc"],
    [Number.NaN, 5],
    [5, Number.NaN],
    [Number.POSITIVE_INFINITY, 5],
  ])("throws a RangeError for %j against %j", (current, previous) => {
    expect(() => changeBetween(current, previous)).toThrow(RangeError);
  });

  const amount = fc.integer({ min: -1000, max: 1000 });

  test.prop([amount, amount.filter((previous) => previous !== 0)])(
    "says up for a larger value and down for a smaller one, never with a sign",
    (current, previous) => {
      fc.pre(current !== previous);
      expect(changeBetween(current, previous)).toEqual({
        kind: current > previous ? "up" : "down",
        percent: expect.stringMatching(/^(?!0$)\d+(\.[1-9])?$/),
      });
    },
  );
});
