import type { Prisma } from "@/generated/prisma/client";
import { defaultLocale } from "@/i18n/locales.generated";
import { fieldUseSchema, formLocaleSchema } from "../contracts/form.schemas";
import type { FormFields } from "../contracts/form.types";

export const FORM_FIELDS = {
  title: true,
  introduction: true,
  consentText: true,
  locale: true,
  nameField: true,
  phoneField: true,
  companyField: true,
} as const satisfies Prisma.InquiryFormSelect;

type FormRow = Prisma.InquiryFormGetPayload<{ select: typeof FORM_FIELDS }>;

export function toFormFields({
  title,
  introduction,
  consentText,
  locale,
  nameField,
  phoneField,
  companyField,
}: FormRow): FormFields {
  return {
    title,
    introduction,
    consentText,
    // WHY: a project can drop a language that a saved form still has.
    locale: formLocaleSchema.catch(defaultLocale).parse(locale),
    nameField: fieldUseSchema.parse(nameField),
    phoneField: fieldUseSchema.parse(phoneField),
    companyField: fieldUseSchema.parse(companyField),
  };
}
