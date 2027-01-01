import { z } from "zod";
import { archiveInputSchema } from "@/shared/lib/archive/archive.schemas";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";
import { readWebsite } from "./website";

export const OTHER_IDENTIFIER = "other";

const NAME_MAX = 200;
const EMAIL_MAX = 254;
const WEBSITE_MAX = 300;

// WHY: Postgres refuses a text with a null character, so the save would fail without a reason.
function text(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .refine((value) => !value.includes("\u0000"));
}

function emptyToNull(value: string): string | null {
  return value === "" ? null : value;
}

function optionalText(max: number) {
  return text(max).transform(emptyToNull).nullable().optional();
}

const emailSchema = text(EMAIL_MAX)
  .toLowerCase()
  .refine((value) => value === "" || z.email().safeParse(value).success)
  .transform(emptyToNull);

const websiteSchema = text(WEBSITE_MAX).transform((typed, context) => {
  if (typed === "") {
    return null;
  }
  const website = readWebsite(typed);
  if (website === null || website.length > WEBSITE_MAX) {
    context.addIssue({ code: "custom" });
    return z.NEVER;
  }
  return website;
});

const countrySchema = z
  .union([z.literal(""), z.string().regex(/^[A-Z]{2}$/)])
  .transform(emptyToNull);

const companyFields = {
  country: countrySchema.nullable().optional(),
  identifierType: z.literal(OTHER_IDENTIFIER).nullable().optional(),
  identifierValue: optionalText(50),
  street: optionalText(200),
  postalCode: optionalText(20),
  city: optionalText(100),
  email: emailSchema.nullable().optional(),
  phone: optionalText(40),
  website: websiteSchema.nullable().optional(),
  ownerId: idSchema.nullable().optional(),
};

interface IdentifierPair {
  identifierType?: string | null;
  identifierValue?: string | null;
}

// WHY: an update that leaves out both keeps the saved pair, so only half of a pair is wrong.
function isWholePair({
  identifierType: type,
  identifierValue: value,
}: IdentifierPair): boolean {
  return (
    (type === undefined) === (value === undefined) &&
    (type === null) === (value === null)
  );
}

const PAIR_RULE = { path: ["identifierValue"] };
const nameSchema = text(NAME_MAX).min(1);

export const createCompanySchema = z
  .object({ name: nameSchema, ...companyFields })
  .refine(isWholePair, PAIR_RULE);

export const updateCompanySchema = z
  .object({
    id: idSchema,
    version: recordVersionSchema,
    name: nameSchema.optional(),
    ...companyFields,
  })
  .refine(isWholePair, PAIR_RULE);

export const archiveCompanySchema = archiveInputSchema.extend({
  duplicateOfId: idSchema.optional(),
});

export type CreateCompanyInput = z.input<typeof createCompanySchema>;
export type UpdateCompanyInput = z.input<typeof updateCompanySchema>;
