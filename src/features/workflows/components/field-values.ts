import type { TransitionFieldView } from "../contracts/status-view.types";

// WHY: null is a choice that nobody made; an option can have an empty text as its value.
export type EnteredValue = string | boolean | null;

export type FieldProblem = "field-required" | "field-invalid";

type SentValue = string | number | boolean | undefined;

type CheckedValue = { value: SentValue } | { problem: FieldProblem };

export function initialValue({ kind }: TransitionFieldView): EnteredValue {
  if (kind === "checkbox") {
    return false;
  }
  return kind === "choice" ? null : "";
}

function decimalSeparator(locale: string): string | undefined {
  return new Intl.NumberFormat(locale, { numberingSystem: "latn" })
    .formatToParts(0.5)
    .find(({ type }) => type === "decimal")?.value;
}

function numberFrom(text: string, locale: string): number {
  const [whole, fraction, ...rest] = text.split(
    decimalSeparator(locale) ?? ".",
  );
  const isNumber =
    /^-?\d+$/.test(whole) &&
    (fraction === undefined || /^\d+$/.test(fraction)) &&
    rest.length === 0;
  return isNumber ? Number(`${whole}.${fraction ?? "0"}`) : Number.NaN;
}

function readValue(
  { kind }: TransitionFieldView,
  entered: EnteredValue,
  locale: string,
): SentValue {
  if (typeof entered !== "string") {
    return entered ?? undefined;
  }
  if (kind === "choice") {
    return entered;
  }
  const text = entered.trim();
  if (text === "") {
    return undefined;
  }
  return kind === "number" ? numberFrom(text, locale) : text;
}

function isWithinLimits(
  {
    minLength = 0,
    maxLength = Infinity,
    min = -Infinity,
    max = Infinity,
  }: TransitionFieldView,
  value: string | number | boolean,
): boolean {
  if (typeof value === "string") {
    return value.length >= minLength && value.length <= maxLength;
  }
  // WHY: a larger number is rounded without a word, and another one would be saved.
  return typeof value === "number"
    ? Math.abs(value) <= Number.MAX_SAFE_INTEGER && value >= min && value <= max
    : true;
}

export function checkedValue(
  field: TransitionFieldView,
  entered: EnteredValue,
  locale: string,
): CheckedValue {
  const value = readValue(field, entered, locale);
  if (value === undefined) {
    return field.required ? { problem: "field-required" } : { value };
  }
  return isWithinLimits(field, value)
    ? { value }
    : { problem: "field-invalid" };
}

export function sentValues(
  fields: readonly TransitionFieldView[],
  entered: readonly EnteredValue[],
  locale: string,
): Record<string, unknown> {
  return Object.fromEntries(
    fields
      .map((field, index) => [
        field.name,
        readValue(field, entered[index], locale),
      ])
      .filter(([, value]) => value !== undefined),
  );
}
