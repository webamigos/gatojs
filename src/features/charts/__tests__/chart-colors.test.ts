import { readFileSync } from "node:fs";
import path from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

type Triple = [number, number, number];
type Matrix = [Triple, Triple, Triple];

const featureRoot = path.resolve(import.meta.dirname, "..");
const chartsCss = () =>
  readFileSync(path.join(featureRoot, "charts.css"), "utf8");
const globalsCss = () =>
  readFileSync(path.join(featureRoot, "../../app/globals.css"), "utf8");

const NORMAL_SIGHT: Matrix = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const PROTANOPIA: Matrix = [
  [0.152286, 1.052583, -0.204868],
  [0.114503, 0.786281, 0.099216],
  [-0.003882, -0.048116, 1.051998],
];
const DEUTERANOPIA: Matrix = [
  [0.367322, 0.860646, -0.227968],
  [0.280085, 0.672501, 0.047413],
  [-0.01182, 0.04294, 0.968881],
];

const LIGHT = {
  "--chart-1": "#257de0",
  "--chart-2": "#f47230",
  "--chart-3": "#00b894",
  "--chart-4": "#f2a600",
  "--chart-5": "#ee7fac",
  "--chart-6": "#008a17",
  "--chart-other": "#8a94a3",
};
const DARK = {
  "--chart-1": "#338ced",
  "--chart-2": "#e76624",
  "--chart-3": "#00a888",
  "--chart-4": "#d28e05",
  "--chart-5": "#e24d8b",
  "--chart-6": "#0aac23",
  "--chart-other": "#7d8899",
};
const NEIGHBORS = [
  ["--chart-1", "--chart-2"],
  ["--chart-2", "--chart-3"],
  ["--chart-3", "--chart-4"],
  ["--chart-4", "--chart-5"],
  ["--chart-5", "--chart-6"],
];
const SIGHTS: [string, Matrix, number][] = [
  ["normal sight", NORMAL_SIGHT, 15],
  ["protanopia", PROTANOPIA, 8],
  ["deuteranopia", DEUTERANOPIA, 8],
];

function tokensOf(css: string, selector: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  postcss.parse(css).walkRules((rule) => {
    if (rule.selector === selector && rule.parent?.type === "root") {
      rule.walkDecls(/^--/, ({ prop, value }) => {
        tokens[prop] = value;
      });
    }
  });
  return tokens;
}

function linearRgb(hex: string): Triple {
  const digits = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);
  if (digits === null) {
    throw new Error(`Not a color of six digits: ${hex}`);
  }
  return digits.slice(1).map((pair) => {
    const channel = Number.parseInt(pair, 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  }) as Triple;
}

function seenWith(matrix: Matrix, [r, g, b]: Triple): Triple {
  return matrix.map(([fromRed, fromGreen, fromBlue]) =>
    Math.min(1, Math.max(0, fromRed * r + fromGreen * g + fromBlue * b)),
  ) as Triple;
}

function oklab([r, g, b]: Triple): Triple {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function difference(first: string, second: string, sight: Matrix): number {
  const [l1, a1, b1] = oklab(seenWith(sight, linearRgb(first)));
  const [l2, a2, b2] = oklab(seenWith(sight, linearRgb(second)));
  return 100 * Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

function contrast(first: string, second: string): number {
  const [darker, lighter] = [first, second]
    .map((color) => {
      const [r, g, b] = linearRgb(color);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    })
    .sort((left, right) => left - right);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("the color math of this test", () => {
  it("agrees with known values", () => {
    expect(contrast("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
    expect(difference("#ffffff", "#000000", NORMAL_SIGHT)).toBeCloseTo(100, 3);
    expect(difference("#777777", "#777777", PROTANOPIA)).toBe(0);
  });

  it("sees colors that only people with color blindness mix up", () => {
    expect(difference("#ff7070", "#a0a03c", NORMAL_SIGHT)).toBeGreaterThan(15);
    expect(difference("#b08000", "#74a000", DEUTERANOPIA)).toBeLessThan(8);
  });
});

describe.each([
  ["light", ":where(:root)", ":root", "#ffffff", LIGHT],
  ["dark", ":where(.dark)", ".dark", "#101c31", DARK],
])(
  "the colors of charts in %s mode",
  (_, selector, globalSelector, card, colors) => {
    const tokens = () => tokensOf(chartsCss(), selector);

    it("are the seven tokens of the plan, in a selector without weight", () => {
      expect(tokens()).toEqual(colors);
    });

    it("were chosen for the color of a card that the app has now", () => {
      expect(tokensOf(globalsCss(), globalSelector)["--card"]).toBe(card);
    });

    describe.each(SIGHTS)("for %s", (_sight, matrix, least) => {
      it.each(NEIGHBORS)("differ between %s and %s", (first, second) => {
        const read = tokens();

        expect(
          difference(read[first], read[second], matrix),
        ).toBeGreaterThanOrEqual(least);
      });
    });
  },
);

describe("the colors of charts", () => {
  it.each([
    "--chart-1",
    "--chart-2",
    "--chart-3",
    "--chart-4",
    "--chart-5",
    "--chart-6",
    "--chart-other",
  ])("%s has a contrast of at least 3:1 with a dark card", (name) => {
    const card = tokensOf(globalsCss(), ".dark")["--card"];

    expect(
      contrast(tokensOf(chartsCss(), ":where(.dark)")[name], card),
    ).toBeGreaterThanOrEqual(3);
  });

  it("are set only in the two selectors without weight, so a project can change them", () => {
    const selectors: string[] = [];
    postcss.parse(chartsCss()).walkDecls(/^--chart-/, ({ parent }) => {
      selectors.push(parent?.type === "rule" ? `${parent}`.split(" {")[0] : "");
    });

    expect([...new Set(selectors)].sort()).toEqual([
      ":where(.dark)",
      ":where(:root)",
    ]);
  });

  it.each(["bar-list.tsx", "trend-line.tsx"])("come with %s", (file) => {
    expect(
      readFileSync(path.join(featureRoot, "components", file), "utf8"),
    ).toMatch(/^import "(\.\.|@\/features\/charts)\/charts\.css";$/m);
  });
});
