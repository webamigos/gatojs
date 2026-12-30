import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { enteredDay, shownDay, typedDayExample } from "@/shared/lib/timezone";

const LOCALES = ["pl", "en", "en-GB", "sv", "ky", "ja", "ar", "fa", "th"];

const realDay = fc
  .date({
    min: new Date("0100-01-01T00:00:00.000Z"),
    max: new Date("9999-12-31T00:00:00.000Z"),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString().slice(0, 10));

describe("shownDay", () => {
  it.each([
    ["pl", "04.03.2026"],
    ["en", "03/04/2026"],
  ])("shows a real day in the form of %s", (locale, expected) => {
    expect(shownDay("2026-03-04", locale)).toBe(expected);
  });

  it.each(["4.3.26", "2026-02-30", "zzzz", " 2026-03-04 ", "  ", ""])(
    "shows %j as it is, because it is not a day",
    (value) => {
      expect(shownDay(value, "pl")).toBe(value);
    },
  );
});

describe("enteredDay", () => {
  it.each([
    ["pl", "4.3.2026", "2026-03-04"],
    ["pl", " 4.3.2026 ", "2026-03-04"],
    ["en", "3/4/2026", "2026-03-04"],
    ["en-GB", "3/4/2026", "2026-04-03"],
  ])("reads in %s the text %j as %s", (locale, text, expected) => {
    expect(enteredDay(text, locale)).toBe(expected);
  });

  it.each(["", "  "])("takes %j as no day", (text) => {
    expect(enteredDay(text, "pl")).toBe("");
  });

  it.each(["4.3.26", " 31.02.2026 ", "zzzz"])(
    "gives %j back unchanged, because it is not a day",
    (text) => {
      expect(enteredDay(text, "pl")).toBe(text);
    },
  );
});

describe("a day that is shown and entered again", () => {
  test.prop([realDay, fc.constantFrom(...LOCALES)])(
    "is the same day in every language",
    (day, locale) => {
      expect(enteredDay(shownDay(day, locale), locale)).toBe(day);
    },
  );

  test.prop([
    fc.string().filter((text) => /\S/.test(text) && !/\d/.test(text)),
    fc.constantFrom(...LOCALES),
  ])("stays the same text when it has no digits", (text, locale) => {
    expect(shownDay(enteredDay(text, locale), locale)).toBe(text);
  });
});

describe("typedDayExample", () => {
  it.each([
    ["pl", "31.12.2027"],
    ["en", "12/31/2027"],
    ["sv", "2027-12-31"],
  ])("is the last day of the year in the form of %s", (locale, expected) => {
    expect(typedDayExample("2027-03-05", locale)).toBe(expected);
  });
});
