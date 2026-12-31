import { describe, expect, it } from "vitest";
import { summaryOf } from "../chart-summary";
import type { ChartValue } from "../contracts/chart-value";

const DAYS = ["2026-12-29", "2026-12-30", "2026-12-31"];

type Kind = Parameters<typeof summaryOf>[2];

const summary = (kind: Kind, ...values: ChartValue[][]) =>
  summaryOf(
    DAYS,
    values.map((one, index) => ({
      key: `${index}`,
      label: `Series ${index}`,
      values: one,
    })),
    kind,
  );

describe.each(["line", "stacked"] as const)(
  "summaryOf one series in a %s chart",
  (kind) => {
    it("compares decimal texts as numbers and keeps the text", () => {
      expect(summary(kind, ["9", "10.50", "-2"])).toEqual({
        lowest: { day: "2026-12-31", value: "-2" },
        highest: { day: "2026-12-30", value: "10.50" },
      });
    });

    it("does not count a day without data as zero", () => {
      expect(summary(kind, [null, 3, 7])).toEqual({
        lowest: { day: "2026-12-30", value: 3 },
        highest: { day: "2026-12-31", value: 7 },
      });
    });

    it("counts zero", () => {
      expect(summary(kind, [4, 0, null])).toEqual({
        lowest: { day: "2026-12-30", value: 0 },
        highest: { day: "2026-12-29", value: 4 },
      });
    });

    it("names the first of equal days", () => {
      expect(summary(kind, [5, 5, 5])).toEqual({
        lowest: { day: "2026-12-29", value: 5 },
        highest: { day: "2026-12-29", value: 5 },
      });
    });
  },
);

describe("summaryOf several series", () => {
  it("compares the sums of days in a stacked chart", () => {
    expect(summary("stacked", [10, "0.1", null], [1, "0.2", null])).toEqual({
      lowest: { day: "2026-12-30", value: 0.3 },
      highest: { day: "2026-12-29", value: 11 },
    });
  });

  it("compares single values in a line chart and names their series", () => {
    expect(summary("line", [10, 2, 5], [1, 8, 6])).toEqual({
      lowest: { day: "2026-12-29", value: 1, seriesLabel: "Series 1" },
      highest: { day: "2026-12-29", value: 10, seriesLabel: "Series 0" },
    });
  });

  it("does not take a day as the lowest of a line chart for the gap of one series", () => {
    expect(summary("line", [null, 5, 6], [7, 8, 9])).toEqual({
      lowest: { day: "2026-12-30", value: 5, seriesLabel: "Series 0" },
      highest: { day: "2026-12-31", value: 9, seriesLabel: "Series 1" },
    });
  });

  it("names the series of a line chart also when the other one has no data", () => {
    expect(summary("line", [null, null, null], [2, 0, 1])).toEqual({
      lowest: { day: "2026-12-30", value: 0, seriesLabel: "Series 1" },
      highest: { day: "2026-12-29", value: 2, seriesLabel: "Series 1" },
    });
  });

  it("names the earliest day of equal values in a line chart, whatever the series", () => {
    expect(summary("line", [5, 1, 9], [1, 9, 5])).toEqual({
      lowest: { day: "2026-12-29", value: 1, seriesLabel: "Series 1" },
      highest: { day: "2026-12-30", value: 9, seriesLabel: "Series 1" },
    });
  });

  it("names the first series of equal values on the same day in a line chart", () => {
    expect(summary("line", [4, 4, 4], ["4.0", 4, 4])).toEqual({
      lowest: { day: "2026-12-29", value: 4, seriesLabel: "Series 0" },
      highest: { day: "2026-12-29", value: 4, seriesLabel: "Series 0" },
    });
  });

  it("compares decimal texts of a line chart as numbers and keeps the text", () => {
    expect(
      summary("line", ["9", "10.50", null], ["0.10", "9.75", "-2"]),
    ).toEqual({
      lowest: { day: "2026-12-31", value: "-2", seriesLabel: "Series 1" },
      highest: { day: "2026-12-30", value: "10.50", seriesLabel: "Series 0" },
    });
  });
});

describe("summaryOf without values", () => {
  it.each(["line", "stacked"] as const)("is null in a %s chart", (kind) => {
    expect(summary(kind, [null, null, null])).toBeNull();
    expect(summary(kind, [null, null, null], [null, null, null])).toBeNull();
    expect(summaryOf([], [], kind)).toBeNull();
  });
});
