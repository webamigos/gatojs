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
