import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { pagesTable, percentile } from "../perf/report";

const TWENTY_TIMES = [
  20, 1, 19, 2, 18, 3, 17, 4, 16, 5, 15, 6, 14, 7, 13, 8, 12, 9, 11, 10,
];

describe("percentile", () => {
  it("takes the 10th of 20 sorted times as p50", () => {
    expect(percentile(TWENTY_TIMES, 50)).toBe(10);
  });

  it("takes the 19th of 20 sorted times as p95", () => {
    expect(percentile(TWENTY_TIMES, 95)).toBe(19);
  });

  it("orders times as numbers, not as text", () => {
    expect(percentile([100, 9, 10], 50)).toBe(10);
  });

  it("rounds the position up when it falls between two times", () => {
    expect(percentile([30, 10, 20], 95)).toBe(30);
  });

  it("returns the only time there is", () => {
    expect(percentile([7.5], 95)).toBe(7.5);
  });

  it("refuses an empty list", () => {
    expect(() => percentile([], 50)).toThrow("No measurements");
  });

  it("leaves the list in the order it came", () => {
    const times = [3, 1, 2];

    percentile(times, 50);

    expect(times).toEqual([3, 1, 2]);
  });

  test.prop([fc.array(fc.integer({ min: 0, max: 5_000 }), { minLength: 1 })])(
    "returns a measured time, and p95 is never below p50",
    (times) => {
      expect(times).toContain(percentile(times, 50));
      expect(times).toContain(percentile(times, 95));
      expect(percentile(times, 95)).toBeGreaterThanOrEqual(
        percentile(times, 50),
      );
    },
  );
});

describe("pagesTable", () => {
  it("prints one Markdown row per page in the given order", () => {
    expect(
      pagesTable([
        {
          page: "Dashboard",
          freshStatements: 6,
          expiredStatements: 12,
          htmlBytes: 70_656,
          gzipBytes: 17_613,
          ttfbP50Ms: 13.6,
          ttfbP95Ms: 28.2,
        },
        {
          page: "Users",
          freshStatements: 8,
          expiredStatements: 13,
          htmlBytes: 29_158_400,
          gzipBytes: 1_258_291,
          ttfbP50Ms: 2_152.4,
          ttfbP95Ms: 2_900,
        },
      ]),
    ).toBe(
      [
        "| Page | SQL, fresh | SQL, expired | HTML | HTML, gzip | TTFB p50 | TTFB p95 |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
        "| Dashboard | 6 | 12 | 69.0 KB | 17.2 KB | 14 ms | 28 ms |",
        "| Users | 8 | 13 | 28,475.0 KB | 1,228.8 KB | 2,152 ms | 2,900 ms |",
      ].join("\n"),
    );
  });
});
