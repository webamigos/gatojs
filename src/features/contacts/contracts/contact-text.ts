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

const countrySchema = z
  .union([z.literal(""), z.string().regex(/^[A-Z]{2}$/)])
  .transform(emptyToNull);

// WHY: a save without these fields, for example from a tab opened before they existed, keeps them.
export const addressFields = {
  street: optionalContactText(200).optional(),
  postalCode: optionalContactText(20).optional(),
  city: optionalContactText(100).optional(),
  country: countrySchema.nullable().optional(),
};
