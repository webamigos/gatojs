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
