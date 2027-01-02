import { z } from "zod";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";
import {
  addressFields,
  contactEmailSchema,
  contactText,
  optionalContactText,
} from "./contact-text";

export const PERSON_NAME_MAX = 100;
const PHONE_MAX = 40;
const JOB_TITLE_MAX = 100;

const personFields = {
  firstName: optionalContactText(PERSON_NAME_MAX),
  lastName: optionalContactText(PERSON_NAME_MAX),
  email: contactEmailSchema,
  phone: optionalContactText(PHONE_MAX),
  ...addressFields,
};

const jobTitle = optionalContactText(JOB_TITLE_MAX);

function hasName({
  firstName,
  lastName,
}: {
  firstName: string | null;
  lastName: string | null;
}): boolean {
  return firstName !== null || lastName !== null;
}

const NAME_RULE = { path: ["lastName"] };

export const personFieldsSchema = z
  .object(personFields)
  .refine(hasName, NAME_RULE);

export const createPersonSchema = z
  .object({
    ...personFields,
    company: z.object({ id: idSchema, jobTitle }).optional(),
  })
  .refine(hasName, NAME_RULE);

export const updatePersonSchema = z
  .object({ id: idSchema, version: recordVersionSchema, ...personFields })
  .refine(hasName, NAME_RULE);

export const erasePersonSchema = z.object({
  id: idSchema,
  typedName: contactText(PERSON_NAME_MAX).min(1),
});

const link = { companyId: idSchema, personId: idSchema };

export const linkPersonSchema = z.object({ ...link, jobTitle });

export const unlinkPersonSchema = z.object(link);

export const setPrimaryPersonSchema = z.object({
  companyId: idSchema,
  personId: idSchema.nullable(),
});
