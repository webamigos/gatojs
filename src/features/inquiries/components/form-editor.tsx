"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { locales } from "@/i18n/locales.generated";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useReloadedRecord } from "@/shared/hooks/use-reloaded-record";
import {
  createFormSchema,
  FIELD_USES,
  formLocaleSchema,
  type FormFieldsInput,
} from "../contracts/form.schemas";
import type { InquiryFormDetails } from "../contracts/form.types";
import { createFormCommand } from "../services/commands/create-form-command";
import { updateFormCommand } from "../services/commands/update-form-command";
import { ChoiceField } from "./choice-field";
import { LabelledField } from "./labelled-field";
import { SectionCard } from "./section-card";
import { useInquiriesAction } from "./use-inquiries-action";

interface FormEditorProps {
  form?: InquiryFormDetails;
}

interface OpenedEditorProps extends FormEditorProps {
  onReload: () => void;
  isReloading: boolean;
}

export function FormEditor({ form }: FormEditorProps): never {
  throw new Error("not implemented");
}
