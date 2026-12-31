import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const moduleRoot = path.resolve(import.meta.dirname, "..");

const sources = readdirSync(moduleRoot, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/.test(file) && !file.includes("__tests__"))
  .map((file) => ({
    file,
    text: readFileSync(path.join(moduleRoot, file), "utf8"),
  }));

const filesWith = (pattern: RegExp): string[] =>
  sources.filter(({ text }) => pattern.test(text)).map(({ file }) => file);

describe("the chart library", () => {
  it("is imported only by the plot", () => {
    expect(filesWith(/["']recharts(\/[^"']*)?["']/)).toEqual([
      "components/time-chart-plot.tsx",
    ]);
  });

  it("reaches the page only through one dynamic import without a server render", () => {
    expect(filesWith(/["'][^"']*\/time-chart-plot["']/)).toEqual([
      "components/time-chart.tsx",
    ]);

    const chart = readFileSync(
      path.join(moduleRoot, "components/time-chart.tsx"),
      "utf8",
    );
    expect(chart.match(/["'][^"']*\/time-chart-plot["']/g)).toHaveLength(1);
    expect(chart).toMatch(/import\(\s*["']\.\/time-chart-plot["']\s*\)/);
    expect(chart).toMatch(/from ["']next\/dynamic["']/);
    expect(chart).toMatch(/ssr:\s*false/);
  });
});
