import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { readChosenPeriod } from "../chosen-period";

const TODAY = "2026-12-31";
const DAY_MS = 86_400_000;
const LAST_30_DAYS = { choice: "30d", from: "2026-12-02", to: "2026-12-31" };

describe("readChosenPeriod", () => {
  it.each([
    ["7d", "2026-12-25"],
    ["30d", "2026-12-02"],
    ["90d", "2026-10-03"],
    ["month", "2026-12-01"],
    ["year", "2026-01-01"],
  ])("reads %s as the days from %s to today", (period, from) => {
    expect(readChosenPeriod({ period }, TODAY)).toEqual({
      choice: period,
      from,
      to: "2026-12-31",
    });
  });

  it("reads an own range", () => {
    expect(
      readChosenPeriod(
        { period: "custom", from: "2026-01-05", to: "2026-01-20" },
        TODAY,
      ),
    ).toEqual({ choice: "custom", from: "2026-01-05", to: "2026-01-20" });
  });

  it("reads an own range of one day", () => {
    expect(
      readChosenPeriod(
        { period: "custom", from: "2026-01-05", to: "2026-01-05" },
        TODAY,
      ),
    ).toEqual({ choice: "custom", from: "2026-01-05", to: "2026-01-05" });
  });

  it("ignores the days in the address when the choice is not an own range", () => {
    expect(
      readChosenPeriod(
        { period: "7d", from: "2026-01-05", to: "2026-01-20" },
        TODAY,
      ),
    ).toEqual({ choice: "7d", from: "2026-12-25", to: "2026-12-31" });
  });

  it("accepts an own range of 1100 days and refuses 1101", () => {
    expect(
      readChosenPeriod(
        { period: "custom", from: "2026-01-01", to: "2029-01-04" },
        TODAY,
      ),
    ).toEqual({ choice: "custom", from: "2026-01-01", to: "2029-01-04" });
    expect(
      readChosenPeriod(
        { period: "custom", from: "2026-01-01", to: "2029-01-05" },
        TODAY,
      ),
    ).toEqual(LAST_30_DAYS);
  });

  it.each([
    ["no parameters", {}],
    ["no input", undefined],
    ["an input that is not an object", "7d"],
    ["an unknown choice", { period: "365d" }],
    ["a name that every object has", { period: "constructor" }],
    ["a repeated choice", { period: ["7d", "90d"] }],
    ["an own range without days", { period: "custom" }],
    ["an own range without the end", { period: "custom", from: "2026-01-05" }],
    ["an own range without the start", { period: "custom", to: "2026-01-05" }],
    [
      "a day that does not exist",
      { period: "custom", from: "2026-02-01", to: "2026-02-30" },
    ],
    [
      "a moment in place of a day",
      { period: "custom", from: "2026-01-05T00:00:00Z", to: "2026-01-20" },
    ],
    [
      "a repeated day",
      { period: "custom", from: ["2026-01-05"], to: "2026-01-20" },
    ],
    [
      "the end before the start",
      { period: "custom", from: "2026-01-20", to: "2026-01-05" },
    ],
  ])("falls back to the last 30 days for %s", (_, input) => {
    expect(readChosenPeriod(input, TODAY)).toEqual(LAST_30_DAYS);
  });

  it("falls back to the choice of the page", () => {
    expect(readChosenPeriod({ period: "custom" }, TODAY, "month")).toEqual({
      choice: "month",
      from: "2026-12-01",
      to: "2026-12-31",
    });
  });

  const anyDay = fc.oneof(
    fc
      .date({
        min: new Date("2019-01-01T00:00:00Z"),
        max: new Date("2032-12-31T00:00:00Z"),
        noInvalidDate: true,
      })
      .map((date) => date.toISOString().slice(0, 10)),
    fc.anything(),
  );

  test.prop([
    fc.oneof(
      fc.anything(),
      fc.record({
        period: fc.oneof(
          fc.constantFrom("7d", "30d", "90d", "month", "year", "custom"),
          fc.anything(),
        ),
        from: anyDay,
        to: anyDay,
      }),
    ),
  ])("gives 1 to 1100 days in order for any address", (input) => {
    const { choice, from, to } = readChosenPeriod(input, TODAY);
    const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;

    expect(["7d", "30d", "90d", "month", "year", "custom"]).toContain(choice);
    expect(days).toBeGreaterThanOrEqual(1);
    expect(days).toBeLessThanOrEqual(1100);
  });
});
