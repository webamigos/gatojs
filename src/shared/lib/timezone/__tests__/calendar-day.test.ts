import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { endOfDayInTimeZone, isCalendarDay } from "@/shared/lib/timezone";

describe("isCalendarDay", () => {
  it.each(["2026-12-01", "2028-02-29", "2026-01-31", "0150-06-15"])(
    "accepts the real calendar day %j",
    (day) => {
      expect(isCalendarDay(day)).toBe(true);
    },
  );

  it.each([
    "2026-02-30",
    "2027-02-29",
    "2026-04-31",
    "2026-13-01",
    "2026-00-10",
    "2026-12-00",
    "2026-12-1",
    "x2026-12-01",
    "2026-12-01x",
    "0099-01-01",
    "not-a-day",
    "",
  ])("rejects %j", (day) => {
    expect(isCalendarDay(day)).toBe(false);
  });
});

const pad = (value: number, width: number): string =>
  String(value).padStart(width, "0");

describe("isCalendarDay properties", () => {
  test.prop([
    fc.integer({ min: 100, max: 9999 }),
    fc.integer({ min: 1, max: 12 }),
    fc.integer({ min: 1, max: 28 }),
  ])(
    "accepts every day 1 to 28 of every month and year",
    (year, month, day) => {
      expect(
        isCalendarDay(`${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`),
      ).toBe(true);
    },
  );

  test.prop([
    fc.integer({ min: 100, max: 9999 }),
    fc.integer({ min: 13, max: 99 }),
    fc.integer({ min: 1, max: 28 }),
  ])("rejects a month above 12", (year, month, day) => {
    expect(isCalendarDay(`${pad(year, 4)}-${month}-${pad(day, 2)}`)).toBe(
      false,
    );
  });

  test.prop([
    fc.integer({ min: 100, max: 9999 }),
    fc.integer({ min: 1, max: 12 }),
    fc.integer({ min: 32, max: 99 }),
  ])("rejects a day above 31", (year, month, day) => {
    expect(isCalendarDay(`${pad(year, 4)}-${pad(month, 2)}-${day}`)).toBe(
      false,
    );
  });
});

describe("endOfDayInTimeZone with an invalid day", () => {
  it("throws a RangeError naming the day for a well-formed day that does not exist", () => {
    expect(() => endOfDayInTimeZone("2026-02-30", "UTC")).toThrow(RangeError);
    expect(() => endOfDayInTimeZone("2026-02-30", "UTC")).toThrow(
      "Invalid calendar day: 2026-02-30",
    );
  });

  it("throws a RangeError naming the day for a malformed day", () => {
    expect(() => endOfDayInTimeZone("not-a-day", "UTC")).toThrow(RangeError);
    expect(() => endOfDayInTimeZone("not-a-day", "UTC")).toThrow(
      "Invalid calendar day: not-a-day",
    );
  });
});
