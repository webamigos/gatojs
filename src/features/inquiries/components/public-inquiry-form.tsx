"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { InlineAlert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { FormError } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import type { PublicForm } from "../contracts/form.types";
import {
  fieldUse,
  OPTIONAL_FIELDS,
  submitInquirySchema,
  wrongAnswers,
} from "../contracts/inquiry.schemas";
import { submitInquiryCommand } from "../services/commands/submit-inquiry-command";
import { LabelledField } from "./labelled-field";

const NOTHING_TYPED = {
  email: "",
  name: "",
  phone: "",
  company: "",
  message: "",
  trap: "",
};

const AUTOCOMPLETE = {
  name: "name",
  phone: "tel",
  company: "organization",
} as const;

const PROBLEMS = {
  "core.record-changed": "form-changed",
  "core.invalid-input": "form-invalid",
  "inquiries.too-many": "errors.too-many",
  "inquiries.form-closed": "errors.form-closed",
} as const;

type Problem = (typeof PROBLEMS)[keyof typeof PROBLEMS] | "errors.save-failed";

interface PublicInquiryFormProps {
  address: string;
  form: PublicForm;
}

export function PublicInquiryForm({
  address,
  form,
}: PublicInquiryFormProps): never {
  throw new Error("not implemented");
}
