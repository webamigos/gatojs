import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import * as timezone from "@/shared/lib/timezone";
import {
  calendarDaySchema,
  optionalCalendarDaySchema,
} from "@/shared/lib/timezone/calendar-day-schemas";

describe("calendarDaySchema", () => {
  it.each(["2026-03-04", "2028-02-29"])("accepts %j", (day) => {
    expect(calendarDaySchema.parse(day)).toBe(day);
  });

  it.each([
    ["a day that does not exist", "2026-02-30"],
    ["a year before 100", "0050-01-01"],
    ["a space before the day", " 2026-03-04"],
    ["a month and a day of one digit", "2026-3-4"],
    ["an empty text", ""],
    ["null", null],
    ["a number", 20260304],
    ["a list", ["2026-03-04"]],
  ])("refuses %s", (_label, value) => {
    expect(calendarDaySchema.safeParse(value).success).toBe(false);
  });

  it("is a string in the date format in JSON Schema", () => {
    expect(z.toJSONSchema(calendarDaySchema)).toMatchObject({
      type: "string",
      format: "date",
    });
  });

  it("gives a string", () => {
    expectTypeOf<z.output<typeof calendarDaySchema>>().toEqualTypeOf<string>();
  });
});

describe("optionalCalendarDaySchema", () => {
  it("turns an empty text into null", () => {
    expect(optionalCalendarDaySchema.parse("")).toBeNull();
  });

  it("keeps a day", () => {
    expect(optionalCalendarDaySchema.parse("2026-03-04")).toBe("2026-03-04");
  });

  it.each([
    ["a day that does not exist", "2026-02-30"],
    ["a space", " "],
    ["null", null],
    ["undefined", undefined],
  ])("refuses %s", (_label, value) => {
    expect(optionalCalendarDaySchema.safeParse(value).success).toBe(false);
  });

  it("gives a string or null", () => {
    expectTypeOf<z.output<typeof optionalCalendarDaySchema>>().toEqualTypeOf<
      string | null
    >();
  });
});

describe("the index of the timezone directory", () => {
  it("does not export the schemas, so client pages do not load zod", () => {
    expect(timezone).not.toHaveProperty("calendarDaySchema");
    expect(timezone).not.toHaveProperty("optionalCalendarDaySchema");
  });
});
