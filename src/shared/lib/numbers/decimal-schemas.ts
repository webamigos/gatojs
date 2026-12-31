import { z } from "zod";
import { compareDecimals, isDecimal, normalizeDecimal } from "./decimal";

export interface DecimalRules {
  integerDigits: number;
  fractionDigits: number;
  min?: string;
  max?: string;
}

function fitsDigits(
  value: string,
  { integerDigits, fractionDigits }: DecimalRules,
): boolean {
  const [integer, fraction = ""] = value.replace(/^-?0*/, "").split(".");
  return integer.length <= integerDigits && fraction.length <= fractionDigits;
}

function isInRange(value: string, { min = "0", max }: DecimalRules): boolean {
  return (
    compareDecimals(value, min) >= 0 &&
    (max === undefined || compareDecimals(value, max) <= 0)
  );
}

export function decimalSchema(rules: DecimalRules): z.ZodType<string, string> {
  return z
    .string()
    .refine(isDecimal, { abort: true })
    .refine((value) => fitsDigits(value, rules), { abort: true })
    .refine((value) => isInRange(value, rules))
    .overwrite(normalizeDecimal);
}

export function optionalDecimalSchema(
  rules: DecimalRules,
): z.ZodType<string | null, string> {
  return z
    .string()
    .transform((value) => (value === "" ? null : value))
    .pipe(decimalSchema(rules).nullable());
}
