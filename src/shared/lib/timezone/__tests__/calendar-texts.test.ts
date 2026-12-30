import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dayNumberText,
  fullDayText,
  monthText,
  weekdayText,
} from "@/shared/lib/timezone";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("fullDayText", () => {
  it.each([
    ["en", "Wednesday, March 4, 2026"],
    ["pl", "środa, 4 marca 2026"],
    ["de", "Mittwoch, 4. März 2026"],
  ])("writes the whole day in %s", (locale, expected) => {
    expect(fullDayText("2026-03-04", locale)).toBe(expected);
  });

  it("writes the Gregorian year in Thai", () => {
    expect(fullDayText("2026-03-04", "th")).toContain("2026");
    expect(fullDayText("2026-03-04", "th")).not.toContain("2569");
  });
});

describe("monthText", () => {
  it.each([
    ["en", "March 2026"],
    ["pl", "marzec 2026"],
    ["de", "März 2026"],
    ["ja", "2026年3月"],
  ])("writes the month and the year in %s", (locale, expected) => {
    expect(monthText("2026-03-04", locale)).toBe(expected);
  });

  it("writes the Gregorian year in Thai", () => {
    expect(monthText("2026-03-04", "th")).toContain("2026");
    expect(monthText("2026-03-04", "th")).not.toContain("2569");
  });

  it("writes the last month that a day can have", () => {
    expect(monthText("9999-12-31", "en")).toBe("December 9999");
  });
});

describe("weekdayText", () => {
  it.each([
    ["en", "Wednesday", "W"],
    ["pl", "środa", "Ś"],
  ])("writes the weekday in %s as %s and as %s", (locale, long, narrow) => {
    expect(weekdayText("2026-03-04", locale, "long")).toBe(long);
    expect(weekdayText("2026-03-04", locale, "narrow")).toBe(narrow);
  });
});

describe("dayNumberText", () => {
  it.each([
    ["2026-03-04", "en", "4"],
    ["2026-03-04", "ja", "4"],
    ["2026-03-04", "fa", "۴"],
    ["2026-03-14", "fa", "۱۴"],
  ])("writes %s in %s as the number %s alone", (day, locale, expected) => {
    expect(dayNumberText(day, locale)).toBe(expected);
  });
});

describe("the texts of a calendar on a computer in another time zone", () => {
  it.each([
    ["America/New_York", 3],
    ["Pacific/Kiritimati", 4],
  ])("stay the same in %s", (zone, localDateOfUtcMidnight) => {
    vi.stubEnv("TZ", zone);
    expect(new Date("2026-03-04T00:00:00.000Z").getDate()).toBe(
      localDateOfUtcMidnight,
    );

    expect(fullDayText("2026-03-04", "en")).toBe("Wednesday, March 4, 2026");
    expect(fullDayText("2026-03-04", "pl")).toBe("środa, 4 marca 2026");
    expect(fullDayText("2026-03-04", "de")).toBe("Mittwoch, 4. März 2026");
    expect(monthText("2026-03-04", "en")).toBe("March 2026");
    expect(monthText("2026-03-01", "en")).toBe("March 2026");
    expect(monthText("2026-03-31", "en")).toBe("March 2026");
    expect(monthText("2026-03-04", "pl")).toBe("marzec 2026");
    expect(monthText("2026-03-04", "de")).toBe("März 2026");
    expect(monthText("2026-03-04", "ja")).toBe("2026年3月");
    expect(monthText("9999-12-31", "en")).toBe("December 9999");
    expect(weekdayText("2026-03-04", "en", "long")).toBe("Wednesday");
    expect(weekdayText("2026-03-04", "en", "narrow")).toBe("W");
    expect(weekdayText("2026-03-04", "pl", "long")).toBe("środa");
    expect(weekdayText("2026-03-04", "pl", "narrow")).toBe("Ś");
    expect(dayNumberText("2026-03-04", "en")).toBe("4");
  });
});

describe("the texts of a day that does not exist", () => {
  it.each([
    ["fullDayText", () => fullDayText("2026-02-30", "en")],
    ["monthText", () => monthText("2026-02-30", "en")],
    ["weekdayText", () => weekdayText("2026-02-30", "en", "long")],
    ["dayNumberText", () => dayNumberText("2026-02-30", "en")],
  ])("are refused by %s", (_name, write) => {
    expect(write).toThrow(RangeError);
    expect(write).toThrow("Invalid calendar day: 2026-02-30");
  });
});
