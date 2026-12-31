import { fc, test } from "@fast-check/vitest";
import { describe, expect } from "vitest";
import {
  currencyUnits,
  enteredDecimal,
  formatMoney,
  isDecimal,
  parseTypedDecimal,
  shownDecimal,
} from "@/shared/lib/numbers";

const LOCALES = ["pl", "en", "de", "fr", "de-CH", "en-IN", "ar-EG"];
const CURRENCIES = ["PLN", "USD", "EUR", "JPY", "KWD", "CHF"];

const decimalText = fc
  .tuple(
    fc.constantFrom("", "-"),
    fc.stringMatching(/^(0|[1-9][0-9]{0,24})$/),
    fc.stringMatching(/^(\.[0-9]{0,20}[1-9])?$/),
  )
  .map(([sign, integer, fraction]) => `${sign}${integer}${fraction}`)
  .filter((text) => text !== "-0");

const typedText = fc.string({
  unit: fc.constantFrom(..."0123456789  ..,,'-\u00a0\u202f\u2212e"),
  maxLength: 14,
});

const ACCEPTED_AND_TYPED_UNITS = [
  { accepted: "kr", typed: "kr" },
  { accepted: "kr", typed: "kr." },
  { accepted: "kr.", typed: "kr." },
  { accepted: "z\u0142", typed: "Z\u0141." },
  { accepted: "S/", typed: "S/." },
  { accepted: "$", typed: "$" },
  { accepted: "m2", typed: "m2" },
  { accepted: "m2", typed: "m2." },
  { accepted: "100 g", typed: "100 g" },
  { accepted: "100 g", typed: "100 g." },
];

const textStartingWithDigit = fc.stringMatching(
  /^[0-9]{1,5}([.,][0-9]{1,3})?$/,
);
const textStartingWithSeparator = fc.stringMatching(/^[.,\u066b][0-9]{1,5}$/);
const textEndingWithDigit = fc.stringMatching(
  /^-?([0-9]{1,4}[.,])?[0-9]{1,5}$/,
);
const textNextToUnit = fc.oneof(
  textStartingWithDigit,
  textStartingWithSeparator,
  textEndingWithDigit,
  typedText,
);

function significantDigits(text: string): string {
  return text.replace(/\D/g, "").replace(/^0+|0+$/g, "");
}

describe.each(LOCALES)("a number in %s", (locale) => {
  test.prop([decimalText])(
    "is the same number after it is shown and read again",
    (value) => {
      expect(parseTypedDecimal(shownDecimal(value, locale, 2), locale)).toBe(
        value,
      );
    },
  );

  test.prop([decimalText, fc.constantFrom(...CURRENCIES)])(
    "is the same number after it is written as money and read again",
    (value, currency) => {
      expect(
        parseTypedDecimal(
          formatMoney(value, currency, locale),
          locale,
          currencyUnits(currency, locale).accepted,
        ),
      ).toBe(value);
    },
  );

  test.prop([typedText])(
    "has one form and all digits of the typed text, or is refused",
    (text) => {
      const read = parseTypedDecimal(text, locale);

      if (read !== null) {
        expect(read).toMatch(/^(?!-0$)-?(0|[1-9]\d*)(\.\d*[1-9])?$/);
        expect(significantDigits(read)).toBe(significantDigits(text));
      }
    },
  );

  test.prop(
    [
      textNextToUnit,
      fc.constantFrom(...ACCEPTED_AND_TYPED_UNITS),
      fc.constantFrom("", " ", "\u00a0"),
      fc.constantFrom("before", "after"),
    ],
    {
      numRuns: 300,
      examples: [["1500", { accepted: "kr", typed: "kr." }, "", "before"]],
    },
  )(
    "is the same with an accepted unit as without it, or is refused",
    (text, { accepted, typed }, gap, side) => {
      const withUnit =
        side === "before" ? `${typed}${gap}${text}` : `${text}${gap}${typed}`;

      expect([null, parseTypedDecimal(text, locale)]).toContain(
        parseTypedDecimal(withUnit, locale, [accepted]),
      );
    },
  );

  test.prop([
    textStartingWithSeparator,
    fc.constantFrom("kr", "S/", "m2"),
    fc.constantFrom("", " ", "\u00a0", "\u202f"),
  ])(
    "is refused when it starts with a separator after a unit, also after a space",
    (text, unit, gap) => {
      expect(
        parseTypedDecimal(`${unit}${gap}${text}`, locale, [unit]),
      ).toBeNull();
    },
  );

  test.prop([textStartingWithDigit])(
    "is refused when its first digit touches a digit of the unit",
    (text) => {
      expect(parseTypedDecimal(`m2${text}`, locale, ["m2"])).toBeNull();
    },
  );

  test.prop([textEndingWithDigit, fc.constantFrom("", " ", ",", ".")])(
    "is refused when a unit that starts with a digit follows it",
    (text, gap) => {
      expect(
        parseTypedDecimal(`${text}${gap}100 g`, locale, ["100 g"]),
      ).toBeNull();
    },
  );

  test.prop([typedText])("is never taken from a refused text", (text) => {
    const entered = enteredDecimal(text, locale);

    if (parseTypedDecimal(text, locale) === null) {
      expect(isDecimal(entered)).toBe(false);
      expect(entered.trim()).toBe(text.trim());
      expect(shownDecimal(entered, locale, 2)).toBe(entered);
    }
  });

  test.prop([
    fc.string().filter((text) => /\S/.test(text) && !/\p{Nd}/u.test(text)),
  ])("is never made from a text without digits", (text) => {
    expect(enteredDecimal(text, locale)).toBe(text);
    expect(shownDecimal(text, locale, 2)).toBe(text);
  });
});
