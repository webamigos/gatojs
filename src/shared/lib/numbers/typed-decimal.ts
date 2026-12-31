import { isDecimal, normalizeDecimal } from "./decimal";
import { digitsOf, writeDecimal } from "./write-decimal";

interface NumberStyle {
  decimal: string | undefined;
  group: string | undefined;
  hasGroupsOfTwo: boolean;
}

const DIRECTION_MARKS = /[\u061c\u200e\u200f]/g;
const FRACTION_SEPARATORS = /[.,\u066b]/g;
const DIGITS = /^\d*$/;
const GROUPS_OF_THREE = /^[1-9]\d{0,2}([ '.,\u066c])\d{3}(?:\1\d{3})*$/;
const GROUPS_OF_TWO = /^[1-9]\d?([ '.,\u066c])(?:\d{2}\1)*\d{3}$/;

function numberStyle(locale: string): NumberStyle {
  const parts = new Intl.NumberFormat(locale, {
    useGrouping: "always",
    minimumFractionDigits: 1,
  }).formatToParts(1234567);
  const integers = parts.filter(({ type }) => type === "integer");
  return {
    decimal: parts.find(({ type }) => type === "decimal")?.value,
    group: parts.find(({ type }) => type === "group")?.value,
    hasGroupsOfTwo: integers.at(-2)?.value.length === 2,
  };
}

function withPlainSigns(text: string, locale: string): string {
  return digitsOf(locale)
    .reduce(
      (plain, digit, value) => plain.replaceAll(digit, String(value)),
      text,
    )
    .replace(DIRECTION_MARKS, "")
    .replace(/\s/g, " ")
    .replaceAll("\u2212", "-")
    .replaceAll("\u2019", "'")
    .toLowerCase()
    .trim();
}

function withoutUnit(text: string, units: readonly string[]): string {
  const longestFirst = [...units].sort((a, b) => b.length - a.length);
  for (const unit of longestFirst) {
    if (text.startsWith(unit)) {
      return text.slice(unit.length).trim();
    }
    if (text.endsWith(unit)) {
      return text.slice(0, text.length - unit.length).trim();
    }
  }
  return text;
}

function splitSign(text: string): { sign: string; unsigned: string } {
  return text.startsWith("-")
    ? { sign: "-", unsigned: text.slice(1).trim() }
    : { sign: "", unsigned: text };
}

function splitSignAndUnit(text: string, units: readonly string[]) {
  const { sign, unsigned } = splitSign(text);
  const number = withoutUnit(unsigned, units);
  return sign ? { sign, unsigned: number } : splitSign(number);
}

function splitFraction(
  text: string,
  { decimal, group }: NumberStyle,
): { integer: string; fraction: string } | null {
  const separators = text.match(FRACTION_SEPARATORS) ?? [];
  const last = separators.at(-1);
  const whole = { integer: text, fraction: "" };
  if (last === undefined) {
    return whole;
  }
  const position = text.lastIndexOf(last);
  const split = {
    integer: text.slice(0, position),
    fraction: text.slice(position + 1),
  };
  if (new Set(separators).size > 1) {
    return split;
  }
  if (separators.length > 1) {
    return whole;
  }
  if (last === decimal || split.fraction.length !== 3) {
    return split;
  }
  return last === group ? whole : null;
}

function isWholeNumber(text: string, { hasGroupsOfTwo }: NumberStyle): boolean {
  return (
    DIGITS.test(text) ||
    GROUPS_OF_THREE.test(text) ||
    (hasGroupsOfTwo && GROUPS_OF_TWO.test(text))
  );
}

export function parseTypedDecimal(
  text: string,
  locale: string,
  units: readonly string[] = [],
): string | null {
  const style = numberStyle(locale);
  const { sign, unsigned } = splitSignAndUnit(
    withPlainSigns(text, locale),
    units.map((unit) => withPlainSigns(unit, locale)),
  );
  const number = splitFraction(unsigned, style);
  if (
    !number ||
    !isWholeNumber(number.integer, style) ||
    !DIGITS.test(number.fraction)
  ) {
    return null;
  }
  const integer = number.integer.replace(/\D/g, "");
  return integer + number.fraction === ""
    ? null
    : normalizeDecimal(`${sign}${integer}.${number.fraction}`);
}

export function enteredDecimal(
  text: string,
  locale: string,
  units?: readonly string[],
): string {
  if (text.trim() === "") {
    return "";
  }
  const number = parseTypedDecimal(text, locale, units);
  if (number !== null) {
    return number;
  }
  // WHY: "1.500" refused in Polish would pass a schema as 1.5; with the space it is no decimal text.
  return isDecimal(text) ? `${text} ` : text;
}

export function shownDecimal(
  value: string,
  locale: string,
  minimumFractionDigits?: number,
): string {
  return isDecimal(value)
    ? writeDecimal(
        value,
        locale,
        { useGrouping: "always" },
        minimumFractionDigits,
      )
    : value;
}
