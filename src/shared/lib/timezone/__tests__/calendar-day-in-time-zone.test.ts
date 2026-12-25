import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.TZ = "Asia/Tokyo";
});

import {
  calendarDayInTimeZone,
  endOfDayInTimeZone,
  startOfDayInTimeZone,
} from "@/shared/lib/timezone";

describe("calendarDayInTimeZone", () => {
  it.each([
    ["2026-12-31T23:30:00Z", "Europe/Warsaw", "2027-01-01"],
    ["2026-12-31T23:30:00Z", "UTC", "2026-12-31"],
    ["2027-01-01T03:00:00Z", "America/New_York", "2026-12-31"],
    ["2026-12-31T22:59:59.999Z", "Europe/Warsaw", "2026-12-31"],
    ["2026-12-31T23:00:00Z", "Europe/Warsaw", "2027-01-01"],
    ["2027-06-30T21:59:59.999Z", "Europe/Warsaw", "2027-06-30"],
    ["2027-06-30T22:00:00Z", "Europe/Warsaw", "2027-07-01"],
    ["2027-03-04T10:00:00Z", "Pacific/Kiritimati", "2027-03-05"],
    ["0150-06-15T12:00:00Z", "UTC", "0150-06-15"],
  ])("%s in %s is on %s", (instant, timeZone, day) => {
    expect(calendarDayInTimeZone(new Date(instant), timeZone)).toBe(day);
  });

  test.prop([
    fc.date({
      min: new Date("2020-01-01T00:00:00Z"),
      max: new Date("2035-12-31T00:00:00Z"),
      noInvalidDate: true,
    }),
    fc.constantFrom(
      "UTC",
      "Europe/Warsaw",
      "America/New_York",
      "Asia/Kolkata",
      "Pacific/Auckland",
    ),
  ])("the moment is between the start and the end of its day", (date, zone) => {
    const day = calendarDayInTimeZone(date, zone);

    expect(startOfDayInTimeZone(day, zone).getTime()).toBeLessThanOrEqual(
      date.getTime(),
    );
    expect(endOfDayInTimeZone(day, zone).getTime()).toBeGreaterThan(
      date.getTime(),
    );
  });
});
