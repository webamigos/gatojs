import { isCalendarDay } from "@/shared/lib/timezone";
import type { TransitionFieldView } from "../contracts/status-view.types";

// WHY: null is a choice that nobody made; an option can have an empty text as its value.
export type EnteredValue = string | boolean | null;

export type FieldProblem =
  "field-required" | "field-invalid" | "number-invalid" | "day-invalid";

const OTHER_SEPARATORS: ReadonlySet<string> = new Set([".", ","]);

const FIRST_YEAR = "1000";

type SentValue = string | number | boolean | undefined;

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

const THOUSANDS = /^\d{3}$/;

function numberFrom(text: string, locale: string): number {
  const [, whole, separator, fraction = "0"] =
    /^(-?\d+)(?:(\D)(\d+))?$/.exec(text) ?? [];
  const own = decimalSeparator(locale);
  // WHY: people and phones also use the separator of another language. Only with three digits
  // after it can it mean thousands.
  const isDecimal =
    separator === undefined ||
    separator === own ||
    (OTHER_SEPARATORS.has(separator) && !THOUSANDS.test(fraction));
  return whole !== undefined && isDecimal
    ? Number(`${whole}.${fraction}`)
    : Number.NaN;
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
    kind,
    minLength = 0,
    maxLength = Infinity,
    min = -Infinity,
    max = Infinity,
  }: TransitionFieldView,
  value: string | number | boolean,
): boolean {
  if (kind === "date") {
    return String(value) >= FIRST_YEAR;
  }
  if (typeof value === "string") {
    return value.length >= minLength && value.length <= maxLength;
  }
  // WHY: a larger number is rounded without a word, and another one would be saved.
  return typeof value === "number"
    ? Math.abs(value) <= Number.MAX_SAFE_INTEGER && value >= min && value <= max
    : true;
}

export function fieldProblem(
  field: TransitionFieldView,
  entered: EnteredValue,
  locale: string,
): FieldProblem | undefined {
  const value = readValue(field, entered, locale);
  if (value === undefined) {
    return field.required ? "field-required" : undefined;
  }
  if (Number.isNaN(value)) {
    return "number-invalid";
  }
  if (field.kind === "date" && !isCalendarDay(String(value))) {
    return "day-invalid";
  }
  return isWithinLimits(field, value) ? undefined : "field-invalid";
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
