import { z } from "zod";

// WHY: Postgres refuses a text with a null character, so the save would fail without a reason.
export function catalogText(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .refine((value) => !value.includes("\u0000"));
}

export function requiredText(max: number) {
  return catalogText(max).min(1);
}

export function optionalText(max: number) {
  return catalogText(max)
    .transform((value) => (value === "" ? null : value))
    .nullable();
}

export function nameKey(name: string): string {
  return name.normalize("NFC").toLowerCase();
}

export function codeKey(code: string): string {
  return code.normalize("NFC").trim().toUpperCase();
}
