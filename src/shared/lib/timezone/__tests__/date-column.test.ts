import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dateColumnToDay, dayToDateColumn } from "@/shared/lib/timezone";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("dayToDateColumn", () => {
  it.each(["UTC", "Pacific/Kiritimati", "America/New_York"])(
    "gives midnight UTC of the day on a server in %s",
    (serverZone) => {
      vi.stubEnv("TZ", serverZone);
      expect(dayToDateColumn("2026-03-04").toISOString()).toBe(
        "2026-03-04T00:00:00.000Z",
      );
    },
  );

  it.each(["2026-02-30", ""])("refuses %j", (day) => {
    expect(() => dayToDateColumn(day)).toThrow(RangeError);
  });
});

describe("dateColumnToDay", () => {
  it.each([
    ["UTC", "2026-03-04T00:00:00.000Z"],
    ["UTC", "2026-03-04T23:59:59.999Z"],
    ["America/New_York", "2026-03-04T00:00:00.000Z"],
    ["America/New_York", "2026-03-04T23:59:59.999Z"],
    ["Pacific/Kiritimati", "2026-03-04T00:00:00.000Z"],
    ["Pacific/Kiritimati", "2026-03-04T23:59:59.999Z"],
  ])("on a server in %s gives the UTC day of %s", (serverZone, moment) => {
    vi.stubEnv("TZ", serverZone);
    expect(dateColumnToDay(new Date(moment))).toBe("2026-03-04");
  });

  it("refuses an invalid date", () => {
    expect(() => dateColumnToDay(new Date(Number.NaN))).toThrow(RangeError);
  });

  it("refuses a year with more than four digits", () => {
    expect(() =>
      dateColumnToDay(new Date("+010000-01-01T00:00:00.000Z")),
    ).toThrow(RangeError);
  });
});

const calendarDays = fc
  .date({
    min: new Date("0100-01-01T00:00:00.000Z"),
    max: new Date("9999-12-31T23:59:59.999Z"),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString().slice(0, 10));

describe("a day written to a date column and read back", () => {
  test.prop([calendarDays])("is the same day", (day) => {
    expect(dateColumnToDay(dayToDateColumn(day))).toBe(day);
  });
});
