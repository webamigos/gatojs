import { afterEach, describe, expect, it, vi } from "vitest";
import { formatCalendarDay } from "@/shared/lib/timezone";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("formatCalendarDay", () => {
  it.each([
    ["en", "Mar 4, 2026"],
    ["en-GB", "4 Mar 2026"],
    ["pl", "4 mar 2026"],
    ["de", "04.03.2026"],
  ])("writes the day in the form of %s", (locale, expected) => {
    expect(formatCalendarDay("2026-03-04", locale)).toBe(expected);
  });

  it("writes the Gregorian year in a locale with another calendar", () => {
    expect(formatCalendarDay("2026-03-04", "th")).toContain("2026");
    expect(formatCalendarDay("2026-03-04", "th")).not.toContain("2569");
  });

  it("keeps the digits of the locale", () => {
    expect(formatCalendarDay("2026-03-04", "fa")).toContain("۲۰۲۶");
  });

  it.each([
    ["America/New_York", 3],
    ["Pacific/Kiritimati", 4],
  ])(
    "writes the same day on a server in %s",
    (serverZone, localDateOfUtcMidnight) => {
      vi.stubEnv("TZ", serverZone);
      expect(new Date("2026-03-04T00:00:00.000Z").getDate()).toBe(
        localDateOfUtcMidnight,
      );
      expect(formatCalendarDay("2026-03-04", "en")).toBe("Mar 4, 2026");
    },
  );

  it("refuses a day that does not exist", () => {
    expect(() => formatCalendarDay("2026-02-30", "en")).toThrow(RangeError);
    expect(() => formatCalendarDay("2026-02-30", "en")).toThrow(
      "Invalid calendar day: 2026-02-30",
    );
  });
});
