import { z } from "zod";
import { archiveInputSchema } from "@/shared/lib/archive/archive.schemas";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";
import {
  contactEmailSchema,
  contactText,
  emptyToNull,
  optionalContactText,
} from "./contact-text";
import { readWebsite } from "./website";

export const OTHER_IDENTIFIER = "other";

const NAME_MAX = 200;
const WEBSITE_MAX = 300;

const websiteSchema = contactText(WEBSITE_MAX).transform((typed, context) => {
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
  identifierValue: optionalContactText(50).optional(),
  street: optionalContactText(200).optional(),
  postalCode: optionalContactText(20).optional(),
  city: optionalContactText(100).optional(),
  email: contactEmailSchema.optional(),
  phone: optionalContactText(40).optional(),
  website: websiteSchema.nullable().optional(),
  ownerId: idSchema.nullable().optional(),
  groupId: idSchema.nullable().optional(),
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
const nameSchema = contactText(NAME_MAX).min(1);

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
