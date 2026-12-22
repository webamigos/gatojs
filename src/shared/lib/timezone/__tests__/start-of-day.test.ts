import { fc, test } from "@fast-check/vitest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  endOfDayInTimeZone,
  startOfDayInTimeZone,
} from "@/shared/lib/timezone";

beforeAll(() => {
  vi.stubEnv("TZ", "Asia/Tokyo");
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe("startOfDayInTimeZone", () => {
  it.each([
    ["2026-12-18", "UTC", "2026-12-18T00:00:00.000Z"],
    ["2026-12-18", "Europe/Warsaw", "2026-12-17T23:00:00.000Z"],
    ["2026-07-01", "Europe/Warsaw", "2026-06-30T22:00:00.000Z"],
    ["2026-03-29", "Europe/Warsaw", "2026-03-28T23:00:00.000Z"],
    ["2026-03-30", "Europe/Warsaw", "2026-03-29T22:00:00.000Z"],
    ["2026-10-25", "Europe/Warsaw", "2026-10-24T22:00:00.000Z"],
    ["2026-10-26", "Europe/Warsaw", "2026-10-25T23:00:00.000Z"],
    ["2026-12-18", "America/Los_Angeles", "2026-12-18T08:00:00.000Z"],
    ["2026-03-08", "America/Los_Angeles", "2026-03-08T08:00:00.000Z"],
    ["2026-03-09", "America/Los_Angeles", "2026-03-09T07:00:00.000Z"],
    ["2026-12-18", "Asia/Kolkata", "2026-12-17T18:30:00.000Z"],
    ["2027-01-01", "Europe/Warsaw", "2026-12-31T23:00:00.000Z"],
    ["2028-03-01", "UTC", "2028-03-01T00:00:00.000Z"],
  ])("the day %s in %s starts at %s", (day, timeZone, expected) => {
    expect(startOfDayInTimeZone(day, timeZone).toISOString()).toBe(expected);
  });

  it.each(["2026-02-30", "2026-13-01", "2026-12-1", "not-a-day", ""])(
    "throws a RangeError naming the invalid day %j",
    (day) => {
      expect(() => startOfDayInTimeZone(day, "Europe/Warsaw")).toThrow(
        new RangeError(`Invalid calendar day: ${day}`),
      );
    },
  );

  test.prop([
    fc.date({
      min: new Date("2020-01-01T00:00:00Z"),
      max: new Date("2035-12-31T00:00:00Z"),
      noInvalidDate: true,
    }),
    fc.constantFrom(
      "UTC",
      "Europe/Warsaw",
      "America/Los_Angeles",
      "America/Santiago",
      "Asia/Kolkata",
      "Pacific/Auckland",
    ),
  ])(
    "the start is on the day and the millisecond before it is not",
    (picked, timeZone) => {
      const day = picked.toISOString().slice(0, 10);
      const start = startOfDayInTimeZone(day, timeZone).getTime();
      const localDay = new Intl.DateTimeFormat("en-CA", { timeZone });

      expect(localDay.format(start)).toBe(day);
      expect(localDay.format(start - 1)).not.toBe(day);
    },
  );
});

describe("a day whose midnight the clock change skips", () => {
  it("starts at the first instant that exists: 01:00 in Santiago on 2026-09-06", () => {
    expect(
      startOfDayInTimeZone("2026-09-06", "America/Santiago").toISOString(),
    ).toBe("2026-09-06T04:00:00.000Z");
  });

  it("ends the day before at the same instant", () => {
    expect(
      endOfDayInTimeZone("2026-09-05", "America/Santiago").toISOString(),
    ).toBe("2026-09-06T04:00:00.000Z");
  });
});
