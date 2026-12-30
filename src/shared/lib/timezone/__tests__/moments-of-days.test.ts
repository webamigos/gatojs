import { describe, expect, it } from "vitest";
import { momentsOfDays, type DayRange } from "@/shared/lib/timezone";

describe("momentsOfDays", () => {
  it("covers the from day through the whole to day in the given timezone", () => {
    expect(
      momentsOfDays({ from: "2026-12-17", to: "2026-12-18" }, "Europe/Warsaw"),
    ).toEqual({
      gte: new Date("2026-12-16T23:00:00.000Z"),
      lt: new Date("2026-12-18T23:00:00.000Z"),
    });
  });

  it("covers a day of 23 hours in full", () => {
    const range: DayRange = { from: "2026-03-29", to: "2026-03-29" };
    expect(momentsOfDays(range, "Europe/Warsaw")).toEqual({
      gte: new Date("2026-03-28T23:00:00.000Z"),
      lt: new Date("2026-03-29T22:00:00.000Z"),
    });
  });

  it("has no upper bound with only from", () => {
    expect(
      momentsOfDays({ from: "2026-12-17" }, "America/Los_Angeles"),
    ).toEqual({
      gte: new Date("2026-12-17T08:00:00.000Z"),
      lt: undefined,
    });
  });

  it("has no lower bound with only to", () => {
    expect(momentsOfDays({ to: "2026-12-17" }, "America/Los_Angeles")).toEqual({
      gte: undefined,
      lt: new Date("2026-12-18T08:00:00.000Z"),
    });
  });

  it("has no bounds without from and to", () => {
    expect(momentsOfDays({}, "Europe/Warsaw")).toEqual({
      gte: undefined,
      lt: undefined,
    });
  });

  it.each(["UTC", "America/Los_Angeles"])(
    "has no upper bound when the to day ends in the year 10000 in %s",
    (timeZone) => {
      expect(momentsOfDays({ to: "9999-12-31" }, timeZone)).toEqual({
        gte: undefined,
        lt: undefined,
      });
    },
  );

  it.each([
    ["9999-12-31", "Europe/Warsaw", "9999-12-31T23:00:00.000Z"],
    ["9999-06-01", "UTC", "9999-06-02T00:00:00.000Z"],
  ])(
    "keeps the upper bound when %s in %s ends within the year 9999",
    (to, timeZone, expected) => {
      expect(momentsOfDays({ to }, timeZone)).toEqual({
        gte: undefined,
        lt: new Date(expected),
      });
    },
  );

  it.each([{ from: "2026-02-30" }, { to: "2026-02-30" }])(
    "refuses a day that does not exist in %j",
    (range) => {
      expect(() => momentsOfDays(range, "UTC")).toThrow(RangeError);
      expect(() => momentsOfDays(range, "UTC")).toThrow(
        "Invalid calendar day: 2026-02-30",
      );
    },
  );
});
