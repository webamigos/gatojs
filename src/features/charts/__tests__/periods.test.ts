import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChartValue } from "../contracts/chart-value";
import { daysOf, fillDays, previousPeriod } from "../periods";

const DAY_MS = 86_400_000;
const FIRST_DAY = Date.UTC(2020, 0, 1) / DAY_MS;
const LAST_DAY = Date.UTC(2032, 11, 31) / DAY_MS;

const dayText = (dayNumber: number): string =>
  new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);
const dayNumberOf = (day: string): number =>
  Date.parse(`${day}T00:00:00Z`) / DAY_MS;

const anyRange = fc
  .tuple(
    fc.integer({ min: FIRST_DAY, max: LAST_DAY }),
    fc.integer({ min: 1, max: 1100 }),
  )
  .map(([first, length]) => ({
    from: dayText(first),
    to: dayText(first + length - 1),
    length,
  }));

const NOT_RANGES = [
  ["the end before the start", "2026-12-31", "2026-12-01"],
  ["a start that is not a day", "2026-02-30", "2026-03-01"],
  ["an end that is not a day", "2026-02-01", "2026-02-30"],
  ["February 29 of a common year", "2026-02-20", "2026-02-29"],
  ["a day without leading zeros", "2026-2-1", "2026-02-03"],
  ["a moment", "2026-02-01T00:00:00Z", "2026-02-03"],
  ["an empty text", "", "2026-02-03"],
];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("previousPeriod", () => {
  it.each([
    [
      "the same number of days just before",
      ["2026-12-25", "2026-12-31"],
      ["2026-12-18", "2026-12-24"],
    ],
    [
      "the same days of the month before",
      ["2026-12-01", "2026-12-15"],
      ["2026-11-01", "2026-11-15"],
    ],
    [
      "a whole month against a shorter whole month",
      ["2026-12-01", "2026-12-31"],
      ["2026-11-01", "2026-11-30"],
    ],
    [
      "the end of a shorter month",
      ["2026-03-01", "2026-03-30"],
      ["2026-02-01", "2026-02-28"],
    ],
    [
      "the year before",
      ["2026-01-01", "2026-12-31"],
      ["2025-01-01", "2025-12-31"],
    ],
    [
      "the year before a leap day",
      ["2028-01-01", "2028-02-29"],
      ["2027-01-01", "2027-02-28"],
    ],
    [
      "the same days of a leap year before",
      ["2025-01-01", "2025-02-28"],
      ["2024-01-01", "2024-02-28"],
    ],
  ])("from the plan: %s", (_, [from, to], [previousFrom, previousTo]) => {
    expect(previousPeriod({ from, to })).toEqual({
      from: previousFrom,
      to: previousTo,
    });
  });

  it.each([
    [
      "one day against the day before",
      ["2026-12-31", "2026-12-31"],
      ["2026-12-30", "2026-12-30"],
    ],
    [
      "the first day of a month against the first day of the month before",
      ["2026-12-01", "2026-12-01"],
      ["2026-11-01", "2026-11-01"],
    ],
    [
      "days over the end of a month",
      ["2026-11-20", "2026-12-10"],
      ["2026-10-30", "2026-11-19"],
    ],
    [
      "days at the start of a year that is not a range from January 1",
      ["2026-01-02", "2026-01-05"],
      ["2025-12-29", "2026-01-01"],
    ],
    [
      "a range within January against December",
      ["2026-01-01", "2026-01-10"],
      ["2025-12-01", "2025-12-10"],
    ],
    [
      "the whole January against the whole December",
      ["2026-01-01", "2026-01-31"],
      ["2025-12-01", "2025-12-31"],
    ],
    [
      "a shorter whole month against a longer whole month",
      ["2026-02-01", "2026-02-28"],
      ["2026-01-01", "2026-01-31"],
    ],
    [
      "the end of February in a leap year",
      ["2028-03-01", "2028-03-30"],
      ["2028-02-01", "2028-02-29"],
    ],
    [
      "days from the first of a month other than January to a later month",
      ["2026-02-01", "2026-03-15"],
      ["2025-12-20", "2026-01-31"],
    ],
    [
      "days from January 1 to a later year",
      ["2025-01-01", "2026-01-31"],
      ["2023-12-02", "2024-12-31"],
    ],
  ])("takes %s", (_, [from, to], [previousFrom, previousTo]) => {
    expect(previousPeriod({ from, to })).toEqual({
      from: previousFrom,
      to: previousTo,
    });
  });

  it.each(NOT_RANGES)("throws a RangeError for %s", (_, from, to) => {
    expect(() => previousPeriod({ from, to })).toThrow(RangeError);
  });

  it.each(["America/Sao_Paulo", "Europe/Warsaw", "Pacific/Apia"])(
    "gives the same days on a machine in %s",
    (timeZone) => {
      vi.stubEnv("TZ", timeZone);

      expect(previousPeriod({ from: "2011-12-31", to: "2011-12-31" })).toEqual({
        from: "2011-12-30",
        to: "2011-12-30",
      });
      expect(previousPeriod({ from: "2018-11-05", to: "2018-11-06" })).toEqual({
        from: "2018-11-03",
        to: "2018-11-04",
      });
      expect(previousPeriod({ from: "2026-03-30", to: "2026-03-31" })).toEqual({
        from: "2026-03-28",
        to: "2026-03-29",
      });
    },
  );

  test.prop([anyRange.filter(({ from }) => !from.endsWith("-01"))])(
    "has as many days as a range that does not start on the first of a month, and ends on the day before it",
    ({ from, to, length }) => {
      const previous = previousPeriod({ from, to });

      expect(dayNumberOf(previous.to)).toBe(dayNumberOf(from) - 1);
      expect(dayNumberOf(previous.to) - dayNumberOf(previous.from) + 1).toBe(
        length,
      );
    },
  );

  test.prop([anyRange])("never overlaps the range", ({ from, to }) => {
    const previous = previousPeriod({ from, to });

    expect(previous.from <= previous.to).toBe(true);
    expect(previous.to < from).toBe(true);
  });
});

describe("daysOf", () => {
  it("lists every day over the end of a month", () => {
    expect(daysOf({ from: "2026-02-27", to: "2026-03-02" })).toEqual([
      "2026-02-27",
      "2026-02-28",
      "2026-03-01",
      "2026-03-02",
    ]);
  });

  it("knows a leap day and the end of a year", () => {
    expect(daysOf({ from: "2028-02-28", to: "2028-03-01" })).toEqual([
      "2028-02-28",
      "2028-02-29",
      "2028-03-01",
    ]);
    expect(daysOf({ from: "2026-12-31", to: "2027-01-01" })).toEqual([
      "2026-12-31",
      "2027-01-01",
    ]);
  });

  it("lists one day for a range of one day", () => {
    expect(daysOf({ from: "2026-12-31", to: "2026-12-31" })).toEqual([
      "2026-12-31",
    ]);
  });

  const CLOCK_CHANGES = [
    ["2018-02-17", "2018-02-19", ["2018-02-17", "2018-02-18", "2018-02-19"]],
    ["2018-11-03", "2018-11-05", ["2018-11-03", "2018-11-04", "2018-11-05"]],
    ["2026-03-28", "2026-03-30", ["2026-03-28", "2026-03-29", "2026-03-30"]],
    ["2026-10-24", "2026-10-26", ["2026-10-24", "2026-10-25", "2026-10-26"]],
    ["2011-12-29", "2011-12-31", ["2011-12-29", "2011-12-30", "2011-12-31"]],
  ] as const;

  it.each(["America/Sao_Paulo", "Europe/Warsaw", "Pacific/Apia"])(
    "has the day when clocks change once on a machine in %s",
    (timeZone) => {
      vi.stubEnv("TZ", timeZone);

      for (const [from, to, days] of CLOCK_CHANGES) {
        expect(daysOf({ from, to })).toEqual(days);
      }
    },
  );

  it("accepts 1100 days and refuses 1101", () => {
    const days = daysOf({ from: "2026-01-01", to: "2029-01-04" });

    expect(days).toHaveLength(1100);
    expect(days.at(-1)).toBe("2029-01-04");
    expect(() => daysOf({ from: "2026-01-01", to: "2029-01-05" })).toThrow(
      RangeError,
    );
  });

  it.each(NOT_RANGES)("throws a RangeError for %s", (_, from, to) => {
    expect(() => daysOf({ from, to })).toThrow(RangeError);
  });

  test.prop([anyRange])(
    "has one text for each day, from the first to the last, in order",
    ({ from, to, length }) => {
      const days = daysOf({ from, to });

      expect(days).toHaveLength(length);
      expect(days[0]).toBe(from);
      expect(days.at(-1)).toBe(to);
      expect(
        days.every(
          (day, index) =>
            index === 0 ||
            dayNumberOf(day) - dayNumberOf(days[index - 1]) === 1,
        ),
      ).toBe(true);
    },
  );
});

describe("fillDays", () => {
  interface CostRow {
    on: string;
    cost: ChartValue;
  }

  const range = { from: "2026-12-29", to: "2026-12-31" };
  const fill = (rows: readonly CostRow[], missing: 0 | null) =>
    fillDays(range, rows, {
      day: ({ on }) => on,
      value: ({ cost }) => cost,
      missing,
    });

  const twoDays: readonly CostRow[] = [
    { on: "2026-12-29", cost: "1.20" },
    { on: "2026-12-31", cost: 3 },
  ];

  it("marks a day without a row as no data", () => {
    expect(fill(twoDays, null)).toEqual(["1.20", null, 3]);
  });

  it("marks a day without a row as zero", () => {
    expect(fill(twoDays, 0)).toEqual(["1.20", 0, 3]);
  });

  it("puts rows in the order of days", () => {
    expect(
      fill(
        [
          { on: "2026-12-31", cost: 3 },
          { on: "2026-12-29", cost: 1 },
          { on: "2026-12-30", cost: 2 },
        ],
        null,
      ),
    ).toEqual([1, 2, 3]);
  });

  it("keeps a row without a value as no data also when a missing day is zero", () => {
    expect(fill([{ on: "2026-12-30", cost: null }], 0)).toEqual([0, null, 0]);
  });

  it("keeps a row with zero when a missing day is no data", () => {
    expect(fill([{ on: "2026-12-30", cost: 0 }], null)).toEqual([
      null,
      0,
      null,
    ]);
  });

  it("fills all days when there are no rows", () => {
    expect(fill([], null)).toEqual([null, null, null]);
    expect(fill([], 0)).toEqual([0, 0, 0]);
  });

  it.each([
    "2026-12-28",
    "2027-01-01",
    "2026-12-30T00:00:00Z",
    "2026-12-32",
    "constructor",
  ])("throws a RangeError for a row of %s, outside the range", (on) => {
    expect(() => fill([{ on, cost: 1 }], null)).toThrow(RangeError);
  });

  it.each<[ChartValue, ChartValue]>([
    [1, 2],
    [1, 1],
    [null, 2],
    [null, null],
    [0, 0],
  ])(
    "throws a RangeError for two rows of one day with %j and %j",
    (first, second) => {
      expect(() =>
        fill(
          [
            { on: "2026-12-30", cost: first },
            { on: "2026-12-30", cost: second },
          ],
          0,
        ),
      ).toThrow(RangeError);
    },
  );

  it("throws a RangeError for a range that ends before it starts", () => {
    expect(() =>
      fillDays({ from: "2026-12-31", to: "2026-12-29" }, [], {
        day: () => "2026-12-30",
        value: () => 1,
        missing: 0,
      }),
    ).toThrow(RangeError);
  });

  const fillMonths = (rows: readonly CostRow[]) =>
    fillDays({ from: "2026-11-15", to: "2027-01-10" }, rows, {
      day: ({ on }) => on,
      value: ({ cost }) => cost,
      missing: 0,
      step: "month",
    });

  it("puts rows of months on every month that touches the range", () => {
    expect(fillMonths([{ on: "2026-12-01", cost: 5 }])).toEqual([0, 5, 0]);
  });

  it("throws a RangeError for a row that is not the first day of a month", () => {
    expect(() => fillMonths([{ on: "2026-12-02", cost: 5 }])).toThrow(
      RangeError,
    );
  });

  it("accepts a row of a week that starts before the range", () => {
    expect(
      fillDays(
        { from: "2026-12-30", to: "2027-01-05" },
        [{ on: "2026-12-28", cost: 3 }],
        {
          day: ({ on }) => on,
          value: ({ cost }) => cost,
          missing: null,
          step: "week",
        },
      ),
    ).toEqual([3, null]);
  });
});
