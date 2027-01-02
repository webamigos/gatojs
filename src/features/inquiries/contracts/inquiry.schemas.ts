import { z } from "zod";
import { transitionInputSchema } from "@/features/workflows/contracts/transition.schemas";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";
import type { FormFields } from "./form.types";
import { optionalText, requiredText } from "./inquiry-text";

const EMAIL_MAX = 254;
const NAME_MAX = 200;
const PHONE_MAX = 50;
const MESSAGE_MAX = 5000;
const NOTE_MAX = 5000;

export const submitInquirySchema = z.strictObject({
  version: recordVersionSchema,
  openedAt: z.number(),
  trap: z.string(),
  email: requiredText(EMAIL_MAX).toLowerCase().pipe(z.email()),
  name: optionalText(NAME_MAX),
  phone: optionalText(PHONE_MAX),
  company: optionalText(NAME_MAX),
  message: requiredText(MESSAGE_MAX),
  hasConsent: z.boolean(),
});

export const changeStatusSchema = transitionInputSchema;

export const assignInquirySchema = z.strictObject({
  id: idSchema,
  ownerId: idSchema.nullable(),
});

// WHY: the note the person saw, so that a status or a person in charge changed meanwhile does not
// stop the note, and a note of somebody else does.
export const saveNoteSchema = z.strictObject({
  id: idSchema,
  note: optionalText(NOTE_MAX),
  noteBefore: optionalText(NOTE_MAX),
});

export type SubmitInquiryInput = z.input<typeof submitInquirySchema>;
export type SubmitInquiryValues = z.output<typeof submitInquirySchema>;

export type AskedFields = Pick<
  FormFields,
  "nameField" | "phoneField" | "companyField" | "consentText"
>;

const USES = {
  name: "nameField",
  phone: "phoneField",
  company: "companyField",
} as const;

export const OPTIONAL_FIELDS = ["name", "phone", "company"] as const;

export type OptionalField = (typeof OPTIONAL_FIELDS)[number];

export function fieldUse(form: AskedFields, field: OptionalField) {
  return form[USES[field]];
}

type Answers = Pick<SubmitInquiryValues, OptionalField | "hasConsent">;

export function wrongAnswers(form: AskedFields, answers: Answers): string[] {
  const wrong: string[] = OPTIONAL_FIELDS.filter((field) => {
    const use = fieldUse(form, field);
    const isEmpty = answers[field] === null;
    return (use === "required" && isEmpty) || (use === "off" && !isEmpty);
  });
  return form.consentText !== null && !answers.hasConsent
    ? [...wrong, "hasConsent"]
    : wrong;
}
