import { z, type ZodType } from "zod";
import type { SignupFieldDefinition, SignupFieldKind } from "./signup-fields";

const TEXT_MAX_LENGTH = 200;
const EMAIL_MAX_LENGTH = 254;
const WITHOUT_CONTROL_CHARACTERS = /^[^\p{Cc}]*$/u;
const TEL_PATTERN = /^[0-9 +\-()]{3,32}$/;

function selectSchema(field: SignupFieldDefinition): ZodType {
  const values = (field.options ?? []).map((option) => option.value);
  return z.string().refine((value) => values.includes(value));
}

function checkboxSchema(field: SignupFieldDefinition): ZodType {
  return field.required ? z.literal(true) : z.boolean();
}

function consentSchema(field: SignupFieldDefinition): ZodType {
  return field.consent === undefined
    ? z.never()
    : z.literal(field.consent.version);
}

const DEFAULT_SCHEMAS: Record<
  SignupFieldKind,
  (field: SignupFieldDefinition) => ZodType
> = {
  text: () =>
    z.string().min(1).max(TEXT_MAX_LENGTH).regex(WITHOUT_CONTROL_CHARACTERS),
  email: () => z.email().max(EMAIL_MAX_LENGTH),
  tel: () => z.string().regex(TEL_PATTERN),
  select: selectSchema,
  checkbox: checkboxSchema,
  consent: consentSchema,
};

export function signupFieldSchema(field: SignupFieldDefinition): ZodType {
  return field.schema ?? DEFAULT_SCHEMAS[field.kind](field);
}
