import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  formatTypedDay,
  isCalendarDay,
  parseTypedDay,
} from "@/shared/lib/timezone";

const LOCALES = [
  "pl",
  "en",
  "en-GB",
  "en-CA",
  "de",
  "fr",
  "es-419",
  "pt-BR",
  "nl",
  "sv",
  "cs",
  "hr",
  "bg",
  "hu",
  "ky",
  "lt",
  "lv",
  "tr",
  "ru",
  "ja",
  "zh",
  "ko",
  "ar",
  "ar-SA",
  "fa",
  "he",
  "hi",
  "th",
  "vi",
];

describe("formatTypedDay", () => {
  it.each([
    ["pl", "04.03.2026"],
    ["en", "03/04/2026"],
    ["en-GB", "04/03/2026"],
    ["nl", "04-03-2026"],
    ["sv", "2026-03-04"],
    ["ja", "2026/03/04"],
    ["th", "04/03/2026"],
  ])("writes the day in the order and separator of %s", (locale, expected) => {
    expect(formatTypedDay("2026-03-04", locale)).toBe(expected);
  });

  it.each([
    ["hr", "04.03.2026"],
    ["bg", "04.03.2026"],
    ["cs", "04.03.2026"],
    ["hu", "2026.03.04"],
    ["ko", "2026.03.04"],
    ["ar", "04/03/2026"],
    ["ar-SA", "04/03/2026"],
    ["fa", "2026/03/04"],
  ])(
    "writes no words, spaces, direction marks or last dot in %s",
    (locale, expected) => {
      expect(formatTypedDay("2026-03-04", locale)).toBe(expected);
    },
  );

  it("writes year, month, day in Kyrgyz, where Intl puts the day before the month", () => {
    expect(formatTypedDay("2026-03-04", "ky")).toBe("2026-03-04");
  });

  it("takes the order of the Gregorian calendar in a locale with another calendar", () => {
    expect(formatTypedDay("2026-03-04", "fa-AF")).toBe("03/04/2026");
  });

  it("writes an allowed separator in Yoruba, where Intl can put only spaces between the parts", () => {
    const typed = formatTypedDay("2026-03-04", "yo");
    expect(typed).toMatch(/^04[./-]03[./-]2026$/);
    expect(parseTypedDay(typed, "yo")).toBe("2026-03-04");
  });

  it("writes four digits of a year before 1000", () => {
    expect(formatTypedDay("0999-01-02", "pl")).toBe("02.01.0999");
  });

  it("refuses a day that does not exist", () => {
    expect(() => formatTypedDay("2026-02-30", "pl")).toThrow(RangeError);
    expect(() => formatTypedDay("2026-02-30", "pl")).toThrow(
      "Invalid calendar day: 2026-02-30",
    );
  });
});

describe("parseTypedDay", () => {
  it.each([
    "04.03.2026",
    "4.3.2026",
    "4/3/2026",
    "4-3-2026",
    "4 3 2026",
    "4  3  2026",
    "4 . 3 . 2026",
    "4  .  3  .  2026",
    "4.3/2026",
    "4 3.2026",
    "04. 03. 2026.",
    "  4.3.2026 ",
    "  04. 03. 2026.  ",
  ])("reads %j in pl as March 4", (text) => {
    expect(parseTypedDay(text, "pl")).toBe("2026-03-04");
  });

  it.each(["pl", "en", "en-GB", "sv", "ky"])(
    "reads 2026-03-04 in %s as March 4",
    (locale) => {
      expect(parseTypedDay("2026-03-04", locale)).toBe("2026-03-04");
    },
  );

  it.each([
    "2026/3/4",
    "2026.3.4",
    "2026 3 4",
    "2026 - 3 - 4",
    "2026. 03. 04.",
    " 2026-03-04 ",
  ])("reads %j, which starts with the year, in pl as March 4", (text) => {
    expect(parseTypedDay(text, "pl")).toBe("2026-03-04");
  });

  it.each([
    ["en", "2026-03-04"],
    ["en-GB", "2026-04-03"],
  ])("reads 3/4/2026 in the order of %s", (locale, expected) => {
    expect(parseTypedDay("3/4/2026", locale)).toBe(expected);
  });

  it("reads two-digit days and months", () => {
    expect(parseTypedDay("31.12.2026", "pl")).toBe("2026-12-31");
    expect(parseTypedDay("12/31/2026", "en")).toBe("2026-12-31");
    expect(parseTypedDay("2026-12-31", "pl")).toBe("2026-12-31");
  });

  it("reads February 29 of a leap year", () => {
    expect(parseTypedDay("29.02.2028", "pl")).toBe("2028-02-29");
  });

  it.each([
    "4.3.26",
    "31.02.2026",
    "29.02.2027",
    "0.3.2026",
    "4.13.2026",
    "4.3",
    "4.3.20266",
    "004.3.2026",
    "4.003.2026",
    "4..3.2026",
    "4.3..2026",
    "4.3.2026..",
    "4.3.2026x",
    "x4.3.2026",
    ".4.3.2026",
    "4,3,2026",
    "4.3.2026.5",
    "4.2026.3",
    "04032026",
    "4.3.0099",
    "",
    " ",
  ])("does not read %j in pl", (text) => {
    expect(parseTypedDay(text, "pl")).toBeNull();
  });

  it.each([
    "2026-02-30",
    "2026-13-04",
    "2026-003-4",
    "2026-3-004",
    "12026-3-4",
    "026-3-4",
    "2026--3-4",
    "2026-3--4",
    "2026-3-4x",
    "x2026-3-4",
    "2026-3-4..",
    "2026-3",
    "2026-3-2026",
    "20260304",
    "0099-03-04",
  ])("does not read %j, which has the year first, in pl", (text) => {
    expect(parseTypedDay(text, "pl")).toBeNull();
  });

  it("does not swap day and month to make a day that exists", () => {
    expect(parseTypedDay("13/04/2026", "en")).toBeNull();
  });

  it.each(["sv", "ky", "hu", "ja", "en-CA"])(
    "does not read a year at the end in %s, which writes the year first",
    (locale) => {
      expect(parseTypedDay("4.3.2026", locale)).toBeNull();
    },
  );

  it("does not read other digits than 0 to 9", () => {
    expect(parseTypedDay("٤/٣/٢٠٢٦", "ar")).toBeNull();
  });
});

const calendarDays = fc
  .date({
    min: new Date("0100-01-01T00:00:00.000Z"),
    max: new Date("9999-12-31T23:59:59.999Z"),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString().slice(0, 10));

const nearlyTypedDays = fc.string({
  unit: fc.constantFrom(..."0123456789./- "),
  maxLength: 14,
});

describe("typed day properties", () => {
  describe.each(LOCALES)("in %s", (locale) => {
    test.prop([calendarDays])(
      "reads back the day it writes, for every day",
      (day) => {
        expect(parseTypedDay(formatTypedDay(day, locale), locale)).toBe(day);
      },
    );
  });

  test.prop([fc.oneof(fc.string({ unit: "binary" }), nearlyTypedDays)])(
    "gives null or a real day for any text",
    (text) => {
      const day = parseTypedDay(text, "pl");
      expect(day === null || isCalendarDay(day)).toBe(true);
    },
  );
});
