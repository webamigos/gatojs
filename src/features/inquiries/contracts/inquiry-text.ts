import { z } from "zod";

// WHY: Postgres refuses a text with a null character, so the save would fail without a reason.
function plainText(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .refine((value) => !value.includes("\u0000"));
}

export function requiredText(max: number) {
  return plainText(max).min(1);
}

export function optionalText(max: number) {
  return plainText(max)
    .transform((value) => (value === "" ? null : value))
    .nullable();
}
