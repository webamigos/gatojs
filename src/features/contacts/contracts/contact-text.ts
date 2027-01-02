import { z } from "zod";

const EMAIL_MAX = 254;

// WHY: Postgres refuses a text with a null character, so the save would fail without a reason.
export function contactText(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .refine((value) => !value.includes("\u0000"));
}

export function emptyToNull(value: string): string | null {
  return value === "" ? null : value;
}

export function optionalContactText(max: number) {
  return contactText(max).transform(emptyToNull).nullable();
}

export const contactEmailSchema = contactText(EMAIL_MAX)
  .toLowerCase()
  .refine((value) => value === "" || z.email().safeParse(value).success)
  .transform(emptyToNull)
  .nullable();
