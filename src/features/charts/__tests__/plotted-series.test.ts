import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChartValue } from "../contracts/chart-value";
import { plottedSeries, type ChartSeries } from "../plotted-series";

const DAYS = ["2026-12-29", "2026-12-30", "2026-12-31"];

function series(
  key: string,
  values: readonly ChartValue[] = [1, 2, 3],
): ChartSeries {
  return { key, label: `Series ${key}`, values };
}

function colored(
  key: string,
  color: NonNullable<ChartSeries["color"]>,
): ChartSeries {
  return { ...series(key), color };
}

function colorsOf(
  given: readonly ChartSeries[],
  kind: "line" | "stacked",
): string[][] {
  return plottedSeries(DAYS, given, kind, "Other").map(({ key, color }) => [
    key,
    color,
  ]);
}

const SIX = ["a", "b", "c", "d", "e", "f"].map((key) => series(key));

const SIX_COLORS = [
  ["a", "--chart-1"],
  ["b", "--chart-2"],
  ["c", "--chart-3"],
  ["d", "--chart-4"],
  ["e", "--chart-5"],
  ["f", "--chart-6"],
];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("plottedSeries", () => {
  it.each(["line", "stacked"] as const)(
    "keeps the order of six series and gives them colors 1 to 6 in a %s chart",
    (kind) => {
      expect(
        plottedSeries(DAYS, SIX, kind, "Other").map(({ key, color }) => [
          key,
          color,
        ]),
      ).toEqual(SIX_COLORS);
    },
  );

  it("keeps the label and the values as they are given", () => {
    expect(
      plottedSeries(DAYS, [series("a", ["1.20", null, 0])], "line", "Other"),
    ).toEqual([
      {
        key: "a",
        label: "Series a",
        values: ["1.20", null, 0],
        color: "--chart-1",
      },
    ]);
  });

  it("puts the seventh and the eighth series of a stacked chart in Other", () => {
    const plotted = plottedSeries(
      DAYS,
      [...SIX, series("g", [null, null, 1]), series("h", [null, 2, 4])],
      "stacked",
      "Pozostałe",
    );

    expect(plotted).toHaveLength(7);
    expect(plotted.slice(0, 6).map(({ key, color }) => [key, color])).toEqual(
      SIX_COLORS,
    );
    expect(plotted[6]).toMatchObject({
      label: "Pozostałe",
      values: [null, 2, 5],
      color: "--chart-other",
    });
  });

  it("does not lose the only series after the sixth in a stacked chart", () => {
    expect(
      plottedSeries(
        DAYS,
        [...SIX, series("g", [7, null, 9])],
        "stacked",
        "Other",
      )
        .slice(6)
        .map(({ values, color }) => [values, color]),
    ).toEqual([[[7, null, 9], "--chart-other"]]);
  });

  it("sums decimal texts in Other as decimal numbers", () => {
    expect(
      plottedSeries(
        DAYS,
        [...SIX, series("g", ["0.1", "10", 0]), series("h", ["0.2", 5, null])],
        "stacked",
        "Other",
      )[6].values,
    ).toEqual([0.3, 15, 0]);
  });

  it("gives Other a key that no series has", () => {
    const keys = plottedSeries(
      DAYS,
      [series("other"), ...SIX, series("g")],
      "stacked",
      "Other",
    ).map(({ key }) => key);

    expect(keys).toHaveLength(7);
    expect(new Set(keys).size).toBe(7);
  });

  it("gives Other its own key also when a series has an empty key", () => {
    expect(
      plottedSeries(
        DAYS,
        [series("other"), series(""), ...SIX],
        "stacked",
        "Other",
      )[6].key,
    ).toBe("other-");
  });

  it.each(["test", "development"])(
    "throws a RangeError for seven lines in %s",
    (environment) => {
      vi.stubEnv("NODE_ENV", environment);

      expect(() =>
        plottedSeries(DAYS, [...SIX, series("g")], "line", "Other"),
      ).toThrow(RangeError);
    },
  );

  it("draws the first six of seven lines in production", () => {
    vi.stubEnv("NODE_ENV", "production");

    expect(
      plottedSeries(DAYS, [...SIX, series("g")], "line", "Other").map(
        ({ key, color }) => [key, color],
      ),
    ).toEqual(SIX_COLORS);
  });

  it.each([
    ["two equal keys", [series("a"), series("a")]],
    ["fewer values than days", [series("a"), series("b", [1, 2])]],
    ["more values than days", [series("a", [1, 2, 3, 4])]],
    [
      "fewer values than days inside Other",
      [...SIX, series("g"), series("h", [1])],
    ],
  ])("throws a RangeError for %s", (_, wrong) => {
    expect(() => plottedSeries(DAYS, wrong, "stacked", "Other")).toThrow(
      RangeError,
    );
  });

  it("gives three series without a color the colors 1 to 3", () => {
    expect(colorsOf([series("a"), series("b"), series("c")], "line")).toEqual([
      ["a", "--chart-1"],
      ["b", "--chart-2"],
      ["c", "--chart-3"],
    ]);
  });

  it.each(["line", "stacked"] as const)(
    "gives the free colors in order to the series without a color in a %s chart",
    (kind) => {
      expect(
        colorsOf([series("a"), colored("b", 1), series("c")], kind),
      ).toEqual([
        ["a", "--chart-2"],
        ["b", "--chart-1"],
        ["c", "--chart-3"],
      ]);
    },
  );

  it("skips every fixed color, also of a later series, when six are plotted", () => {
    expect(
      colorsOf(
        [
          series("a"),
          colored("b", 6),
          series("c"),
          series("d"),
          colored("e", 2),
          series("f"),
        ],
        "line",
      ),
    ).toEqual([
      ["a", "--chart-1"],
      ["b", "--chart-6"],
      ["c", "--chart-3"],
      ["d", "--chart-4"],
      ["e", "--chart-2"],
      ["f", "--chart-5"],
    ]);
  });

  it("keeps the fixed color of a series when the order changes", () => {
    expect(colorsOf([colored("a", 3), colored("b", 6)], "line")).toEqual([
      ["a", "--chart-3"],
      ["b", "--chart-6"],
    ]);
    expect(colorsOf([colored("b", 6), colored("a", 3)], "line")).toEqual([
      ["b", "--chart-6"],
      ["a", "--chart-3"],
    ]);
  });

  it.each([
    ["line", "test"],
    ["stacked", "test"],
    ["line", "production"],
  ] as const)(
    "throws a RangeError with both keys for the same color in a %s chart in %s",
    (kind, environment) => {
      vi.stubEnv("NODE_ENV", environment);

      expect(() =>
        colorsOf([colored("a", 3), series("c"), colored("b", 3)], kind),
      ).toThrow(new RangeError("The series a and b have the same color: 3"));
    },
  );

  it("names the same color of the first and the sixth series", () => {
    const [, b, c, d, e] = SIX;

    expect(() =>
      colorsOf([colored("a", 5), b, c, d, e, colored("f", 5)], "stacked"),
    ).toThrow(new RangeError("The series a and f have the same color: 5"));
  });

  it.each([
    ["a color of a plotted series", colored("g", 3), series("h")],
    ["the same color twice", colored("g", 2), colored("h", 2)],
    ["a color that no plotted series has fixed", series("g"), colored("h", 1)],
  ])("does not use the colors of the series in Other: %s", (_, g, h) => {
    const [a, b, , d, e, f] = SIX;

    expect(
      plottedSeries(
        DAYS,
        [a, b, colored("c", 3), d, e, f, g, h],
        "stacked",
        "Other",
      ).map(({ color }) => color),
    ).toEqual([
      "--chart-1",
      "--chart-2",
      "--chart-3",
      "--chart-4",
      "--chart-5",
      "--chart-6",
      "--chart-other",
    ]);
  });
});
