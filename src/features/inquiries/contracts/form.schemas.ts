import { z } from "zod";
import { locales } from "@/i18n/locales.generated";
import { recordVersionSchema } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";
import { optionalText, requiredText } from "./inquiry-text";

const TITLE_MAX = 120;
const LONG_TEXT_MAX = 2000;
const NOTIFIED_MAX = 50;

export const FIELD_USES = ["off", "optional", "required"] as const;

export const fieldUseSchema = z.enum(FIELD_USES);

export const formLocaleSchema = z.enum(locales);

const formFields = {
  title: requiredText(TITLE_MAX),
  introduction: optionalText(LONG_TEXT_MAX),
  consentText: optionalText(LONG_TEXT_MAX),
  locale: formLocaleSchema,
  nameField: fieldUseSchema,
  phoneField: fieldUseSchema,
  companyField: fieldUseSchema,
  isConfirmationOn: z.boolean(),
  notifiedUserIds: z
    .array(idSchema)
    .max(NOTIFIED_MAX)
    .transform((ids) => [...new Set(ids)]),
};

export const createFormSchema = z.strictObject(formFields);

export const updateFormSchema = z.strictObject({
  ...formFields,
  id: idSchema,
  version: recordVersionSchema,
});

export const formIdSchema = z.strictObject({ id: idSchema });

export type FieldUse = z.infer<typeof fieldUseSchema>;
export type FormFieldsInput = z.input<typeof createFormSchema>;
