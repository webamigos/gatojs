import { describe, expect, it } from "vitest";
import { defineNumbering } from "../../define-numbering";
import { parseNumber, renderNumber } from "../number-format";

const target = {
  model: "OrganizationModuleSetup",
  field: "moduleKey",
} as const;

const monthly = defineNumbering({
  ...target,
  key: "formats.monthly",
  format: "REQ/{n}/{MM}/{YYYY}",
  reset: "monthly",
});

const padded = defineNumbering({
  ...target,
  key: "formats.padded",
  format: "{n:4}",
  reset: "never",
});

const shortYear = defineNumbering({
  ...target,
  key: "formats.short-year",
  format: "R{YY}-{n:3}",
  reset: "yearly",
});

const fiscalStart = defineNumbering({
  ...target,
  key: "formats.fiscal-start",
  format: "INV/{n}/{FY}",
  reset: "yearly",
  yearStartsIn: 4,
});

const fiscalEnd = defineNumbering({
  ...target,
  key: "formats.fiscal-end",
  format: "INV/{n}/{FYE}",
  reset: "yearly",
  yearStartsIn: 4,
});

const fiscalWithDate = defineNumbering({
  ...target,
  key: "formats.fiscal-with-date",
  format: "INV/{n}/{MM}/{YYYY}/{FY}",
  reset: "yearly",
  yearStartsIn: 4,
});

const calendarFiscal = defineNumbering({
  ...target,
  key: "formats.calendar-fiscal",
  format: "{n}/{FY}/{FYE}",
  reset: "yearly",
  yearStartsIn: 1,
});

const repeatedYear = defineNumbering({
  ...target,
  key: "formats.repeated-year",
  format: "{YYYY}/{n}/{YYYY}",
  reset: "yearly",
});

const specialCharacters = defineNumbering({
  ...target,
  key: "formats.special-characters",
  format: "$&A.B+(C)[D]*^|\\d?{n}$1$",
  reset: "never",
});

describe("renderNumber", () => {
  it("fills in the counter, the month and the year", () => {
    expect(renderNumber(monthly, { value: 12, day: "2027-01-05" })).toBe(
      "REQ/12/01/2027",
    );
  });

  it("adds zeros up to the width and never cuts a longer counter", () => {
    expect(renderNumber(padded, { value: 12, day: "2027-01-05" })).toBe("0012");
    expect(renderNumber(padded, { value: 12345, day: "2027-01-05" })).toBe(
      "12345",
    );
  });

  it("writes a two-digit year", () => {
    expect(renderNumber(shortYear, { value: 7, day: "2027-11-30" })).toBe(
      "R27-007",
    );
  });

  it("writes the year in which the fiscal year starts or ends", () => {
    expect(renderNumber(fiscalStart, { value: 1, day: "2028-03-31" })).toBe(
      "INV/1/2027",
    );
    expect(renderNumber(fiscalStart, { value: 1, day: "2028-04-01" })).toBe(
      "INV/1/2028",
    );
    expect(renderNumber(fiscalEnd, { value: 1, day: "2028-03-31" })).toBe(
      "INV/1/2028",
    );
    expect(renderNumber(fiscalEnd, { value: 1, day: "2028-04-01" })).toBe(
      "INV/1/2029",
    );
  });

  it("starts and ends the fiscal year in one year when it begins in January", () => {
    expect(renderNumber(calendarFiscal, { value: 1, day: "2027-06-01" })).toBe(
      "1/2027/2027",
    );
  });

  it("copies the fixed parts as they are, special characters too", () => {
    expect(
      renderNumber(specialCharacters, { value: 7, day: "2027-01-05" }),
    ).toBe("$&A.B+(C)[D]*^|\\d?7$1$");
  });

  it.each([
    ["formats.text-before", "A{n}", "A7"],
    ["formats.text-after", "{n}B", "7B"],
    ["formats.token-name-in-text", "aMMb{n}-YY-", "aMMb7-YY-"],
  ])("keeps the text around the counter of %s, %s", (key, format, number) => {
    const numbering = defineNumbering({
      ...target,
      key,
      format,
      reset: "never",
    });

    expect(renderNumber(numbering, { value: 7, day: "2027-01-05" })).toBe(
      number,
    );
    expect(parseNumber(numbering, number)).toEqual({ value: 7, period: "all" });
  });

  it("names the numbering, the value and the day it cannot write", () => {
    expect(() =>
      renderNumber(shortYear, { value: 1, day: "2100-01-01" }),
    ).toThrow(
      new RangeError(
        "numbering formats.short-year: the format cannot hold the value 1 on 2100-01-01",
      ),
    );
    expect(() =>
      renderNumber(monthly, { value: 1_000_000_000, day: "2027-01-05" }),
    ).toThrow(
      new RangeError(
        "numbering formats.monthly: the format cannot hold the value 1000000000 on 2027-01-05",
      ),
    );
  });

  it.each(["2027-02-30", "31.01.2027"])("refuses the day %j", (day) => {
    expect(() => renderNumber(monthly, { value: 1, day })).toThrow(RangeError);
    expect(() => renderNumber(padded, { value: 1, day })).toThrow(RangeError);
  });

  it("refuses a day outside 2000 to 2099 only with a two-digit year", () => {
    expect(() =>
      renderNumber(shortYear, { value: 1, day: "1999-12-31" }),
    ).toThrow(RangeError);
    expect(renderNumber(shortYear, { value: 1, day: "2000-01-01" })).toBe(
      "R00-001",
    );
    expect(renderNumber(shortYear, { value: 1, day: "2099-12-31" })).toBe(
      "R99-001",
    );
    expect(() =>
      renderNumber(shortYear, { value: 1, day: "2100-01-01" }),
    ).toThrow(RangeError);
    expect(renderNumber(monthly, { value: 1, day: "1999-12-31" })).toBe(
      "REQ/1/12/1999",
    );
  });
});

describe("parseNumber", () => {
  it("reads the counter and the period of each kind of reset", () => {
    expect(parseNumber(monthly, "REQ/12/01/2027")).toEqual({
      value: 12,
      period: "2027-01",
    });
    expect(parseNumber(shortYear, "R27-007")).toEqual({
      value: 7,
      period: "2027",
    });
    expect(parseNumber(fiscalStart, "INV/12/2027")).toEqual({
      value: 12,
      period: "FY2027",
    });
    expect(parseNumber(fiscalEnd, "INV/12/2028")).toEqual({
      value: 12,
      period: "FY2027",
    });
    expect(parseNumber(fiscalWithDate, "INV/12/03/2028/2027")).toEqual({
      value: 12,
      period: "FY2027",
    });
    expect(parseNumber(padded, "12345")).toEqual({
      value: 12345,
      period: "all",
    });
  });

  it("reads the longest counter", () => {
    expect(parseNumber(monthly, "REQ/999999999/01/2027")).toEqual({
      value: 999_999_999,
      period: "2027-01",
    });
  });

  it.each([
    ["an extra zero", "REQ/012/01/2027"],
    ["another letter case", "req/12/01/2027"],
    ["month 13", "REQ/12/13/2027"],
    ["month 0", "REQ/12/00/2027"],
    ["a year that no calendar day has", "REQ/12/01/0000"],
    ["a counter of 0", "REQ/0/01/2027"],
    ["a counter with 10 digits", "REQ/1234567890/01/2027"],
    ["no counter", "REQ//01/2027"],
    ["a sign", "REQ/+12/01/2027"],
    ["an exponent", "REQ/1e3/01/2027"],
    ["a space inside", "REQ/ 12/01/2027"],
    ["a space at the end", "REQ/12/01/2027 "],
    ["a line break at the end", "REQ/12/01/2027\n"],
    ["a second line", "REQ/12/01/2027\nREQ/13/01/2027"],
    ["a line break inside", "REQ/12\n/01/2027"],
    ["a null character", "REQ/12/01/2027\u0000"],
    ["text before the number", "xREQ/12/01/2027"],
    ["Arabic-Indic digits in the counter", "REQ/\u0661\u0662/01/2027"],
    ["Arabic-Indic digits in the month", "REQ/12/\u0660\u0661/2027"],
    ["Arabic-Indic digits in the year", "REQ/12/01/\u0662\u0660\u0662\u0667"],
    ["fullwidth digits", "REQ/\uff11\uff12/01/2027"],
    ["no text", ""],
  ])("refuses %s", (_reason, text) => {
    expect(parseNumber(monthly, text)).toBeNull();
  });

  it("refuses a million digits and a million other characters", () => {
    expect(
      parseNumber(monthly, `REQ/${"1".repeat(1_000_000)}/01/2027`),
    ).toBeNull();
    expect(
      parseNumber(monthly, `REQ/12/01/2027${"/".repeat(1_000_000)}`),
    ).toBeNull();
  });

  it.each(["12", "00012", "0000"])(
    "refuses %s when the counter has 4 digits",
    (text) => {
      expect(parseNumber(padded, text)).toBeNull();
    },
  );

  it("refuses dates that contradict each other", () => {
    expect(parseNumber(repeatedYear, "2027/1/2027")).toEqual({
      value: 1,
      period: "2027",
    });
    expect(parseNumber(repeatedYear, "2027/1/2028")).toBeNull();
    expect(parseNumber(calendarFiscal, "1/2027/2028")).toBeNull();
    expect(parseNumber(fiscalWithDate, "INV/12/03/2028/2028")).toBeNull();
  });

  it("matches the special characters of a format only literally", () => {
    expect(parseNumber(specialCharacters, "$&A.B+(C)[D]*^|\\d?7$1$")).toEqual({
      value: 7,
      period: "all",
    });
    expect(
      parseNumber(specialCharacters, "$&AxB+(C)[D]*^|\\d?7$1$"),
    ).toBeNull();
    expect(parseNumber(specialCharacters, "$&A.BBCD7$1")).toBeNull();
  });
});
