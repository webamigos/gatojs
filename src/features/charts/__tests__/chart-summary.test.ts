import { describe, expect, it } from "vitest";
import { summaryOf } from "../chart-summary";
import type { ChartValue } from "../contracts/chart-value";

const DAYS = ["2026-12-29", "2026-12-30", "2026-12-31"];

const summary = (...values: ChartValue[][]) =>
  summaryOf(
    DAYS,
    values.map((one, index) => ({
      key: `${index}`,
      label: `Series ${index}`,
      values: one,
    })),
  );

describe("summaryOf", () => {
  it("compares decimal texts as numbers and keeps the text", () => {
    expect(summary(["9", "10.50", "-2"])).toEqual({
      lowest: { day: "2026-12-31", value: "-2" },
      highest: { day: "2026-12-30", value: "10.50" },
    });
  });

  it("does not count a day without data as zero", () => {
    expect(summary([null, 3, 7])).toEqual({
      lowest: { day: "2026-12-30", value: 3 },
      highest: { day: "2026-12-31", value: 7 },
    });
  });

  it("counts zero", () => {
    expect(summary([4, 0, null])).toEqual({
      lowest: { day: "2026-12-30", value: 0 },
      highest: { day: "2026-12-29", value: 4 },
    });
  });

  it("compares the sums of days for more series", () => {
    expect(summary([10, "0.1", null], [1, "0.2", null])).toEqual({
      lowest: { day: "2026-12-30", value: 0.3 },
      highest: { day: "2026-12-29", value: 11 },
    });
  });

  it("names the first of equal days", () => {
    expect(summary([5, 5, 5])).toEqual({
      lowest: { day: "2026-12-29", value: 5 },
      highest: { day: "2026-12-29", value: 5 },
    });
  });

  it("is null when there is no value", () => {
    expect(summary([null, null, null], [null, null, null])).toBeNull();
    expect(summaryOf([], [])).toBeNull();
  });
});
