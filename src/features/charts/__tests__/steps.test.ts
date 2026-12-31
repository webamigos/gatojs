import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stepsOf } from "../steps";

const DAY_MS = 86_400_000;
const FIRST_DAY = Date.UTC(2020, 0, 1) / DAY_MS;
const LAST_DAY = Date.UTC(2032, 11, 31) / DAY_MS;
const MONDAY = 1;

const dayText = (dayNumber: number): string =>
  new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);
const dayNumberOf = (day: string): number =>
  Date.parse(`${day}T00:00:00Z`) / DAY_MS;

const anyRange = fc
  .tuple(
    fc.integer({ min: FIRST_DAY, max: LAST_DAY }),
    fc.integer({ min: 1, max: 1100 }),
  )
  .map(([first, length]) => ({ first, last: first + length - 1 }));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("stepsOf", () => {
  it("lists every day of the range", () => {
    expect(stepsOf({ from: "2026-12-30", to: "2027-01-05" }, "day")).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
      "2027-01-04",
      "2027-01-05",
    ]);
  });

  it.each([
    [
      "in the middle of a week",
      ["2026-12-30", "2027-01-05"],
      ["2026-12-28", "2027-01-04"],
    ],
    ["on one Sunday", ["2027-01-03", "2027-01-03"], ["2026-12-28"]],
    ["on one Monday", ["2027-01-04", "2027-01-04"], ["2027-01-04"]],
    [
      "from Sunday to Monday",
      ["2027-01-03", "2027-01-04"],
      ["2026-12-28", "2027-01-04"],
    ],
  ])("starts weeks on Monday for a range %s", (_, [from, to], weeks) => {
    expect(stepsOf({ from, to }, "week")).toEqual(weeks);
  });

  it.each([
    ["two years", ["2026-12-30", "2027-01-05"], ["2026-12-01", "2027-01-01"]],
    [
      "a short month after January 31",
      ["2026-01-31", "2026-03-01"],
      ["2026-01-01", "2026-02-01", "2026-03-01"],
    ],
    ["one month", ["2026-02-01", "2026-02-28"], ["2026-02-01"]],
  ])("lists the first days of months in %s", (_, [from, to], months) => {
    expect(stepsOf({ from, to }, "month")).toEqual(months);
  });

  it("starts weeks on Monday also on a machine in America/Sao_Paulo", () => {
    vi.stubEnv("TZ", "America/Sao_Paulo");

    expect(stepsOf({ from: "2018-11-04", to: "2018-11-05" }, "week")).toEqual([
      "2018-10-29",
      "2018-11-05",
    ]);
  });

  it.each([
    ["the end before the start", "2026-12-31", "2026-12-30"],
    ["a day that does not exist", "2026-02-01", "2026-02-30"],
    ["1101 days", "2026-01-01", "2029-01-05"],
  ])("throws a RangeError for %s", (_, from, to) => {
    expect(() => stepsOf({ from, to }, "month")).toThrow(RangeError);
  });

  test.prop([anyRange])(
    "covers every range with whole weeks that start on Monday",
    ({ first, last }) => {
      const weeks = stepsOf(
        { from: dayText(first), to: dayText(last) },
        "week",
      ).map(dayNumberOf);

      expect(
        weeks.every((day) => new Date(day * DAY_MS).getUTCDay() === MONDAY),
      ).toBe(true);
      expect(
        weeks.every(
          (day, index) => index === 0 || day - weeks[index - 1] === 7,
        ),
      ).toBe(true);
      expect(first - weeks[0]).toBeGreaterThanOrEqual(0);
      expect(first - weeks[0]).toBeLessThan(7);
      expect(last - weeks[weeks.length - 1]).toBeGreaterThanOrEqual(0);
      expect(last - weeks[weeks.length - 1]).toBeLessThan(7);
    },
  );
});
