import type { Locale } from "@/i18n/config";
import type { FieldUse } from "./form.schemas";

export interface FormFields {
  title: string;
  introduction: string | null;
  consentText: string | null;
  locale: Locale;
  nameField: FieldUse;
  phoneField: FieldUse;
  companyField: FieldUse;
}

export interface FormMails {
  isConfirmationOn: boolean;
  notifiedUserIds: string[];
}

export interface InquiryFormRow {
  id: string;
  title: string;
  url: string;
  isOpen: boolean;
}

export interface InquiryFormDetails
  extends FormFields, FormMails, InquiryFormRow {
  version: string;
}

export interface PublicForm extends FormFields {
  organizationName: string;
  version: string;
  openedAt: number;
}
