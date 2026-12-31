import { describe, expect, it } from "vitest";
import { isLoneValue, plotRows, rowKey } from "../plot-rows";
import type { PlottedSeries } from "../plotted-series";

const FIRST: PlottedSeries = {
  key: "gpt-4.1",
  label: "First",
  color: "--chart-1",
  values: ["1.5", null, -2, 0],
};
const SECOND: PlottedSeries = {
  key: "second",
  label: "Second",
  color: "--chart-2",
  values: [3, null, -1, 0],
};
const THIRD: PlottedSeries = {
  key: "third",
  label: "Third",
  color: "--chart-3",
  values: [-1, null, 4, null],
};

describe("plotRows", () => {
  it("has the values by color and the outer series on both sides of zero", () => {
    expect(plotRows(4, [FIRST, SECOND, THIRD])).toEqual([
      {
        index: 0,
        values: { "--chart-1": 1.5, "--chart-2": 3, "--chart-3": -1 },
        topColor: "--chart-2",
        bottomColor: "--chart-3",
      },
      {
        index: 1,
        values: { "--chart-1": null, "--chart-2": null, "--chart-3": null },
        topColor: undefined,
        bottomColor: undefined,
      },
      {
        index: 2,
        values: { "--chart-1": -2, "--chart-2": -1, "--chart-3": 4 },
        topColor: "--chart-3",
        bottomColor: "--chart-2",
      },
      {
        index: 3,
        values: { "--chart-1": 0, "--chart-2": 0, "--chart-3": null },
        topColor: undefined,
        bottomColor: undefined,
      },
    ]);
  });
});

it("reads the value of a series by its color", () => {
  expect(rowKey("--chart-1")).toBe("values.--chart-1");
});

describe("isLoneValue", () => {
  it.each([
    ["between two gaps", [null, 5, null], 1, true],
    ["the only value", [0], 0, true],
    ["first before a gap", [5, null, 6], 0, true],
    ["last after a gap", [5, null, 6], 2, true],
    ["a gap", [null, null, null], 1, false],
    ["next to a value before", [5, 6, null], 1, false],
    ["next to a value after", [null, 5, 0], 1, false],
  ])("%s", (_, values, index, expected) => {
    expect(isLoneValue(values, index)).toBe(expected);
  });
});
