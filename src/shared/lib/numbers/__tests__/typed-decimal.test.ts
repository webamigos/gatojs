import { describe, expect, it } from "vitest";
import {
  enteredDecimal,
  parseTypedDecimal,
  shownDecimal,
} from "@/shared/lib/numbers";

describe("parseTypedDecimal: one kind of separator", () => {
  it.each([
    ["pl", "15000.00", "15000"],
    ["pl", "15000,00", "15000"],
    ["pl", "1,500", "1.5"],
    ["pl", "1.50", "1.5"],
    ["pl", "1.5000", "1.5"],
    ["pl", "1.234.567", "1234567"],
    ["pl", "1,234,567", "1234567"],
    ["en", "1,500", "1500"],
    ["en", "1.500", "1.5"],
    ["en", "1500,50", "1500.5"],
    ["en", "1,5", "1.5"],
    ["en", "1,5000", "1.5"],
    ["en", "123,456", "123456"],
    ["de", "1.500", "1500"],
    ["de", "1,500", "1.5"],
    ["de", "1500.50", "1500.5"],
    ["de", "1.5000", "1.5"],
    ["de-CH", "1.500", "1.5"],
    ["ar-EG", "1500.5", "1500.5"],
  ])("reads in %s the text %j as %s", (locale, text, expected) => {
    expect(parseTypedDecimal(text, locale)).toBe(expected);
  });

  it.each([
    ["pl", "1.500"],
    ["pl", "-1.500"],
    ["pl", "1.505"],
    ["pl", "1500.500"],
    ["fr", "1.500"],
    ["de-CH", "1,500"],
    ["ar-EG", "1.500"],
    ["ar-EG", "1,500"],
  ])(
    "refuses in %s the text %j, because it can be read in two ways",
    (locale, text) => {
      expect(parseTypedDecimal(text, locale)).toBeNull();
    },
  );
});

describe("parseTypedDecimal: groups of thousands", () => {
  it.each([
    ["pl", "1 500,50", "1500.5"],
    ["pl", "1\u00a0500,50", "1500.5"],
    ["pl", "1\u202f500,50", "1500.5"],
    ["pl", "1 500,505", "1500.505"],
    ["pl", "12 345 678", "12345678"],
    ["pl", "1.500,50", "1500.5"],
    ["pl", "1,500.50", "1500.5"],
    ["pl", "1.500.000,5", "1500000.5"],
    ["pl", "1'500,50", "1500.5"],
    ["en", "1.500,50", "1500.5"],
    ["en", "1,500,000.5", "1500000.5"],
    ["de-CH", "1'234.50", "1234.5"],
    ["de-CH", "1\u2019234.50", "1234.5"],
    ["en-IN", "12,34,567.50", "1234567.5"],
    ["en-IN", "12,34,567", "1234567"],
    ["en-IN", "12,345.50", "12345.5"],
    ["en-IN", "1,234,567.50", "1234567.5"],
  ])("reads in %s the text %j as %s", (locale, text, expected) => {
    expect(parseTypedDecimal(text, locale)).toBe(expected);
  });

  it.each([
    ["en", "12,34,567.50"],
    ["en-IN", "1,23,45"],
    ["en-IN", "1,2,345"],
    ["en-IN", "1,23,4567"],
    ["en", "1500,500"],
    ["en", "1500,500.50"],
    ["en", ",500"],
    ["en", "1,,500"],
    ["en", "1,50.5"],
    ["de", "1500.500"],
    ["pl", "15 00,50"],
    ["pl", "15\u00a000,50"],
    ["fr", "12\u202f34"],
    ["pl", "1500 000"],
    ["pl", "1 5000"],
    ["pl", "1 500 00"],
    ["pl", "1,5,5"],
    ["pl", "1'50"],
    ["pl", "15\u201900"],
    ["de-CH", "15\u201900"],
    ["en", "0,500"],
    ["en", "-0,500"],
    ["en", "012,345"],
    ["en", "0,500,000"],
    ["en", "0,500.50"],
    ["en-IN", "0,12,345"],
    ["de", "0.500"],
    ["pl", "0 500"],
    ["pl", "0.500,50"],
  ])(
    "refuses in %s the text %j, because its groups are not groups of thousands",
    (locale, text) => {
      expect(parseTypedDecimal(text, locale)).toBeNull();
    },
  );

  it.each(["1.500,50,5", "1,500.50.5", "1,500 000", "1 500,5 00"])(
    "refuses %j, because only one separator starts the fraction and nothing groups it",
    (text) => {
      expect(parseTypedDecimal(text, "pl")).toBeNull();
    },
  );
});

describe("parseTypedDecimal: white space that does not group", () => {
  it.each([
    ["a tab", "12\t345"],
    ["a tab between groups", "1\t500,50"],
    ["a tab next to a space", "12 \t345"],
    ["a line feed", "12\n345"],
    ["a carriage return", "12\r345"],
    ["a Windows line break", "12\r\n345"],
    ["a line separator", "12\u2028345"],
    ["a thin space", "12\u2009345"],
    ["a tab after the minus", "-\t12"],
  ])("refuses a text with %s inside", (_label, text) => {
    expect(parseTypedDecimal(text, "pl")).toBeNull();
    expect(parseTypedDecimal(text, "en")).toBeNull();
  });

  it.each(["1500\tkr", "1500\nkr", "kr\t1500", "kr\n1500"])(
    "refuses %j, because the unit is in another cell or line",
    (text) => {
      expect(parseTypedDecimal(text, "nb", ["NOK", "kr"])).toBeNull();
    },
  );
});

describe("parseTypedDecimal: one form of a number", () => {
  it.each([
    ["1500,50", "1500.5"],
    ["0,00", "0"],
    ["0", "0"],
    ["000", "0"],
    ["007", "7"],
    ["100", "100"],
    ["100,00", "100"],
    ["0,05", "0.05"],
    ["10,050", "10.05"],
    [",5", "0.5"],
    [".5", "0.5"],
    ["5,", "5"],
    ["5.", "5"],
    ["-0", "0"],
    ["-0,00", "0"],
    ["-0,5", "-0.5"],
    ["-,5", "-0.5"],
    ["-12,50", "-12.5"],
    ["\u221212,50", "-12.5"],
    ["- 12,50", "-12.5"],
    ["-1 500,50", "-1500.5"],
    [" 1500,50 ", "1500.5"],
    ["99999999999999999999,99", "99999999999999999999.99"],
    ["0,12345678901234567890123", "0.12345678901234567890123"],
  ])("reads %j as %s", (text, expected) => {
    expect(parseTypedDecimal(text, "pl")).toBe(expected);
  });

  it.each([
    "",
    "   ",
    "1e3",
    "abc",
    "-",
    ",",
    ".",
    "-,",
    "--5",
    "5-",
    "1-5",
    "0x10",
    "Infinity",
    "NaN",
    "5abc",
    "abc5",
  ])("refuses %j, because it is not a number", (text) => {
    expect(parseTypedDecimal(text, "pl")).toBeNull();
  });
});

describe("parseTypedDecimal: digits of the locale", () => {
  it.each([
    ["\u0661\u066c\u0665\u0660\u0660\u066b\u0665", "1500.5"],
    ["\u0661\u066c\u0665\u0660\u0660", "1500"],
    ["\u0661\u066b\u0665\u0660\u0660", "1.5"],
    ["\u061c-\u0661\u0662\u066b\u0665", "-12.5"],
    [
      "\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669",
      "123456789",
    ],
    ["1500", "1500"],
  ])("reads in ar-EG the text %j as %s", (text, expected) => {
    expect(parseTypedDecimal(text, "ar-EG")).toBe(expected);
  });
});

describe("parseTypedDecimal: units", () => {
  it.each([
    "1 500 z\u0142",
    "1\u00a0500\u00a0z\u0142",
    "1500z\u0142",
    "1500 Z\u0141",
    "1500 PLN",
    "pln 1500",
    "PLN1500",
    "1500",
  ])("reads %j as 1500 when zloty is an accepted unit", (text) => {
    expect(parseTypedDecimal(text, "pl", ["PLN", "z\u0142"])).toBe("1500");
  });

  it.each([
    ["en", "-$1,500.50", ["USD", "$"], "-1500.5"],
    ["en", "$1,500.50", ["USD", "$"], "1500.5"],
    ["de-CH", "CHF-1'500.50", ["CHF"], "-1500.5"],
    ["pl", "-12,50 z\u0142", ["PLN", "z\u0142"], "-12.5"],
    ["ar-EG", "1500 US$", ["$", "US$"], "1500"],
    ["en", "US$ 1500", ["$", "US$"], "1500"],
    ["pl", "5 kg.", ["kg."], "5"],
    ["pl", "7,25%", ["%"], "7.25"],
  ])(
    "reads in %s the text %j with the units %j as %s",
    (locale, text, units, expected) => {
      expect(parseTypedDecimal(text, locale, units)).toBe(expected);
    },
  );

  it.each([
    ["no unit is accepted", "1500 z\u0142", undefined],
    ["the list of units is empty", "1500 z\u0142", []],
    ["another unit is accepted", "1500 z\u0142", ["EUR"]],
    ["the unit is inside of the number", "12 z\u0142 5", ["PLN", "z\u0142"]],
    ["there is no number", "z\u0142", ["PLN", "z\u0142"]],
    ["the unit stands on both sides", "PLN 1500 PLN", ["PLN"]],
    ["letters follow the unit", "1500 PLNX", ["PLN"]],
    ["a dot in the unit is not any letter", "5 kgx", ["kg."]],
  ])("refuses the text when %s", (_reason, text, units) => {
    expect(parseTypedDecimal(text, "pl", units)).toBeNull();
  });
});

describe("parseTypedDecimal: white space around the whole text", () => {
  it.each([
    "1500,5\t",
    "1500,5\n",
    "1500,5\r\n",
    "\t1500,5",
    "\n 1500,5 \t",
    "1500,5 kr\n",
    "\tkr 1500,5",
  ])("reads %j as 1500.5, because a copied cell ends with it", (text) => {
    expect(parseTypedDecimal(text, "nb", ["NOK", "kr"])).toBe("1500.5");
    expect(enteredDecimal(text, "nb", ["NOK", "kr"])).toBe("1500.5");
  });

  it("still refuses a tab between two cells when a line break follows them", () => {
    expect(parseTypedDecimal("12\t345\n", "pl")).toBeNull();
  });

  it.each(["\t", "\n", " \r\n"])("enters %j as no number", (text) => {
    expect(enteredDecimal(text, "pl")).toBe("");
  });
});

describe("parseTypedDecimal: a separator right after a leading unit", () => {
  it.each([
    ["nb", "kr.1500", ["NOK", "kr"]],
    ["sv", "kr.1500", ["SEK", "kr"]],
    ["en-PK", "Rs.1500", ["PKR", "Rs"]],
    ["es-PE", "S/.1500", ["PEN", "S/"]],
    ["pl", "z\u0142.50", ["PLN", "z\u0142"]],
    ["pl", "z\u0142,50", ["PLN", "z\u0142"]],
    ["nb", "KR.1500", ["NOK", "kr"]],
    ["nb", "kr.1500,50", ["NOK", "kr"]],
    ["nb", "-kr.1500", ["NOK", "kr"]],
    ["nb", "kr .50", ["NOK", "kr"]],
    ["nb", "kr ,5", ["NOK", "kr"]],
    ["nb", "kr\u00a0,5", ["NOK", "kr"]],
    ["ar-EG", "US$\u066b\u0665", ["US$"]],
    ["ar-EG", "US$ \u066b\u0665", ["US$"]],
  ])(
    "refuses in %s the text %j, because the dot can belong to the unit",
    (locale, text, units) => {
      expect(parseTypedDecimal(text, locale, units)).toBeNull();
    },
  );

  it.each([
    ["nb", ",5", ["NOK", "kr"], "0.5"],
    ["nb", ",5 kr", ["NOK", "kr"], "0.5"],
    ["nb", "kr0,5", ["NOK", "kr"], "0.5"],
    ["nb", "kr1500", ["NOK", "kr"], "1500"],
    ["en-PK", "Rs.1500", ["PKR", "Rs."], "1500"],
    ["en-PK", "Rs.1500", ["Rs", "Rs."], "1500"],
    ["ar-EG", "\u066b\u0665", ["US$"], "0.5"],
  ])("still reads in %s the text %j with the units %j as %s", (...row) => {
    const [locale, text, units, expected] = row;

    expect(parseTypedDecimal(text, locale, units)).toBe(expected);
  });
});

describe("parseTypedDecimal: a unit with digits", () => {
  it.each([
    ["pl", "2100 g", ["100 g"]],
    ["pl", "2,5100 g", ["100 g"]],
    ["pl", "m2500", ["m2"]],
    ["pl", "M2500", ["m2"]],
    ["pl", "-m2500", ["m2"]],
    ["ar-EG", "m2\u0665\u0660\u0660", ["m2"]],
    ["pl", "2 100 g", ["100 g"]],
    ["pl", "2\u00a0100 g", ["100 g"]],
    ["en", "2,100 g", ["100 g"]],
    ["en", "2 100 g", ["100 g"]],
    ["pl", "2100 g", ["g", "100 g"]],
    ["pl", "m2500", ["m", "m2"]],
    ["pl", "m2500", ["m2", "m"]],
  ])(
    "refuses in %s the text %j with the units %j, because the number has no clear end",
    (locale, text, units) => {
      expect(parseTypedDecimal(text, locale, units)).toBeNull();
    },
  );

  it.each([
    ["15 m2", ["m2"], "15"],
    ["15m2", ["m2"], "15"],
    ["15 m2", ["m", "m2"], "15"],
    ["m2 500", ["m2"], "500"],
    ["m3/h500", ["m3/h"], "500"],
    ["m500", ["m", "m2"], "500"],
    ["m500", ["m2", "m"], "500"],
  ])("reads %j with the units %j as %s", (text, units, expected) => {
    expect(parseTypedDecimal(text, "pl", units)).toBe(expected);
  });
});

describe("enteredDecimal", () => {
  it.each(["", "   ", "\u00a0"])("takes %j as no number", (text) => {
    expect(enteredDecimal(text, "pl")).toBe("");
  });

  it("gives the number for a text that can be read", () => {
    expect(enteredDecimal("1 500,50", "pl")).toBe("1500.5");
    expect(enteredDecimal("0", "pl")).toBe("0");
  });

  it("reads a text with an accepted unit", () => {
    expect(enteredDecimal("1 500 z\u0142", "pl", ["z\u0142"])).toBe("1500");
    expect(enteredDecimal("1 500 z\u0142", "pl")).toBe("1 500 z\u0142");
  });

  it.each(["abc", " abc ", "1e3", "1.500 ", "15 00,50", "-"])(
    "gives %j back unchanged, because it cannot be read for certain",
    (text) => {
      expect(enteredDecimal(text, "pl")).toBe(text);
    },
  );
});

describe("enteredDecimal: a text pasted with something that can change the amount", () => {
  it.each([
    ["12\t345", []],
    ["12\n345", []],
    ["kr.1500", ["kr"]],
    ["2100 g", ["100 g"]],
  ])("gives %j with the units %j back unchanged", (text, units) => {
    expect(enteredDecimal(text, "nb", units)).toBe(text);
  });
});

describe("enteredDecimal: a refused text that looks like a decimal text", () => {
  it.each([
    ["pl", "1.500", "1.500 "],
    ["pl", "1.505", "1.505 "],
    ["pl", "-1.500", "-1.500 "],
    ["de", "1500.500", "1500.500 "],
    ["de", "0.500", "0.500 "],
  ])(
    "gives back in %s the text %j as %j, so nobody takes it for a number",
    (locale, text, expected) => {
      expect(enteredDecimal(text, locale)).toBe(expected);
      expect(shownDecimal(expected, locale, 2)).toBe(expected);
    },
  );

  it("adds no second space when the text is entered again", () => {
    expect(enteredDecimal("1.500 ", "pl")).toBe("1.500 ");
  });

  it("adds no space where the text can be read", () => {
    expect(enteredDecimal("1.500", "de")).toBe("1500");
    expect(enteredDecimal("1.500", "en")).toBe("1.5");
    expect(enteredDecimal("0,500", "en")).toBe("0,500");
  });
});

describe("shownDecimal", () => {
  it.each([
    ["1500.5", "pl", 2, "1\u00a0500,50"],
    ["1500.505", "pl", 2, "1\u00a0500,505"],
    ["1500", "pl", 2, "1\u00a0500,00"],
    ["0", "pl", 2, "0,00"],
    ["-1500.5", "pl", 2, "-1\u00a0500,50"],
    ["1500.5", "en", 2, "1,500.50"],
    ["1500.5", "fr", 2, "1\u202f500,50"],
    ["1234567.5", "de-CH", 2, "1'234'567.50"],
    ["1234567.5", "en-IN", 2, "12,34,567.50"],
    ["1500.5", "ar-EG", 2, "\u0661\u066c\u0665\u0660\u0660\u066b\u0665\u0660"],
  ])(
    "shows %s in %s with at least %i digits after the separator as %j",
    (value, locale, digits, expected) => {
      expect(shownDecimal(value, locale, digits)).toBe(expected);
    },
  );

  it.each([
    ["1234567", "de", "1.234.567"],
    ["1500", "pl", "1\u00a0500"],
    ["1500.5", "pl", "1\u00a0500,5"],
    ["99999999999999999999.99", "en", "99,999,999,999,999,999,999.99"],
    ["0.12345678901234567890123", "pl", "0,12345678901234567890123"],
  ])(
    "adds no digit and rounds none away: %s in %s is %j",
    (value, locale, expected) => {
      expect(shownDecimal(value, locale)).toBe(expected);
    },
  );

  it("does not round a fraction longer than Intl can format", () => {
    const value = `0.${"1".repeat(101)}`;

    expect(parseTypedDecimal(shownDecimal(value, "pl", 2), "pl")).toBe(value);
  });

  it.each([
    "",
    "   ",
    "abc",
    "1e3",
    "Infinity",
    "NaN",
    "0x10",
    "+5",
    " 1500 ",
    "1500,50",
  ])("shows %j as it is, because it is not a decimal text", (value) => {
    expect(shownDecimal(value, "pl", 2)).toBe(value);
  });
});
