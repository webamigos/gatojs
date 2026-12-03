import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.TZ = "Asia/Tokyo";
});

import { endOfDayInTimeZone } from "@/shared/lib/timezone";

describe("endOfDayInTimeZone", () => {
  it("Europe/Warsaw winter day 2026-12-01 ends at 2026-12-01T23:00:00.000Z", () => {
    expect(
      endOfDayInTimeZone("2026-12-01", "Europe/Warsaw").toISOString(),
    ).toBe("2026-12-01T23:00:00.000Z");
  });

  it("America/New_York winter day 2026-12-01 ends at 2026-12-02T05:00:00.000Z", () => {
    expect(
      endOfDayInTimeZone("2026-12-01", "America/New_York").toISOString(),
    ).toBe("2026-12-02T05:00:00.000Z");
  });

  it("Europe/Warsaw summer day 2026-07-01 ends at 2026-07-01T22:00:00.000Z", () => {
    expect(
      endOfDayInTimeZone("2026-07-01", "Europe/Warsaw").toISOString(),
    ).toBe("2026-07-01T22:00:00.000Z");
  });

  it("UTC day 2026-12-01 ends at 2026-12-02T00:00:00.000Z", () => {
    expect(endOfDayInTimeZone("2026-12-01", "UTC").toISOString()).toBe(
      "2026-12-02T00:00:00.000Z",
    );
  });

  it("the Warsaw spring DST day 2026-03-29 ends at 2026-03-29T22:00:00.000Z", () => {
    expect(
      endOfDayInTimeZone("2026-03-29", "Europe/Warsaw").toISOString(),
    ).toBe("2026-03-29T22:00:00.000Z");
  });

  it("the Warsaw day before spring DST ends at 2026-03-28T23:00:00.000Z", () => {
    expect(
      endOfDayInTimeZone("2026-03-28", "Europe/Warsaw").toISOString(),
    ).toBe("2026-03-28T23:00:00.000Z");
  });

  it("the Warsaw autumn DST day 2026-10-25 ends at 2026-10-25T23:00:00.000Z", () => {
    expect(
      endOfDayInTimeZone("2026-10-25", "Europe/Warsaw").toISOString(),
    ).toBe("2026-10-25T23:00:00.000Z");
  });

  it("the last day of the year rolls over to the next year", () => {
    expect(
      endOfDayInTimeZone("2026-12-31", "Europe/Warsaw").toISOString(),
    ).toBe("2026-12-31T23:00:00.000Z");
    expect(endOfDayInTimeZone("2026-12-31", "UTC").toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
  });

  it("leap day 2028-02-29 in UTC ends at 2028-03-01T00:00:00.000Z", () => {
    expect(endOfDayInTimeZone("2028-02-29", "UTC").toISOString()).toBe(
      "2028-03-01T00:00:00.000Z",
    );
  });

  it("the end of a day is later than its start", () => {
    expect(
      endOfDayInTimeZone("2026-12-01", "Europe/Warsaw").getTime(),
    ).toBeGreaterThan(new Date("2026-11-30T23:00:00.000Z").getTime());
  });

  it.each(["2026-02-30", "2026-13-01", "2026-12-1", "not-a-day", ""])(
    "rejects the invalid calendar day %j",
    (day) => {
      expect(() => endOfDayInTimeZone(day, "Europe/Warsaw")).toThrow();
    },
  );

  const zones = [
    "UTC",
    "Europe/Warsaw",
    "America/New_York",
    "Asia/Kolkata",
    "Pacific/Auckland",
  ];

  test.prop([
    fc.date({
      min: new Date("2020-01-01T00:00:00Z"),
      max: new Date("2035-12-31T00:00:00Z"),
      noInvalidDate: true,
    }),
    fc.constantFrom(...zones),
  ])(
    "the last millisecond before the result is on the chosen day and the result is local midnight",
    (picked, timeZone) => {
      const day = picked.toISOString().slice(0, 10);
      const end = endOfDayInTimeZone(day, timeZone);
      const localDay = new Intl.DateTimeFormat("en-CA", { timeZone }).format(
        new Date(end.getTime() - 1),
      );
      const localMidnight = new Intl.DateTimeFormat("en-GB", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }).format(end);

      expect(localDay).toBe(day);
      expect(localMidnight).toBe("00:00:00");
    },
  );
});
