import { describe, expect, it } from "vitest";
import { readDayRange, type DayRangeKeys } from "../day-range";

describe("readDayRange", () => {
  it("reads from and to", () => {
    expect(readDayRange({ from: "2026-03-01", to: "2026-03-31" })).toEqual({
      from: "2026-03-01",
      to: "2026-03-31",
    });
  });

  it("reads the given names instead of from and to", () => {
    const keys: DayRangeKeys = { from: "dueFrom", to: "dueTo" };
    expect(
      readDayRange(
        { dueFrom: "2026-03-01", dueTo: "2026-03-31", from: "2020-01-01" },
        keys,
      ),
    ).toEqual({ from: "2026-03-01", to: "2026-03-31" });
  });

  it("does not fall back to from and to when the given names are missing", () => {
    expect(
      readDayRange(
        { from: "2020-01-01", to: "2020-01-31" },
        { from: "dueFrom", to: "dueTo" },
      ),
    ).toEqual({ from: undefined, to: undefined });
  });

  it("ignores a day that does not exist and keeps the other end", () => {
    expect(readDayRange({ from: "2026-02-30", to: "2026-03-31" })).toEqual({
      from: undefined,
      to: "2026-03-31",
    });
    expect(readDayRange({ from: "2026-03-01", to: "2026-02-30" })).toEqual({
      from: "2026-03-01",
      to: undefined,
    });
  });

  it.each([
    ["a list of days", { from: ["2026-03-01"] }],
    ["no parameters", {}],
    ["empty texts", { from: "", to: "" }],
    ["a year before 100", { from: "0050-01-01" }],
  ])("gives no range for %s", (_label, raw) => {
    expect(readDayRange(raw)).toEqual({ from: undefined, to: undefined });
  });

  it("returns a range whose first day is after the last one as given", () => {
    expect(readDayRange({ from: "2026-03-31", to: "2026-03-01" })).toEqual({
      from: "2026-03-31",
      to: "2026-03-01",
    });
  });
});
