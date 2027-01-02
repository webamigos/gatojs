"use client";

import { useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { fetchOptions } from "@/shared/lib/options/fetch-options";
import { splitName } from "../contracts/inquiry-sender";
import {
  createContactSchema,
  type CreateContactInput,
} from "../contracts/inquiry.schemas";
import type { InquiryDetails } from "../contracts/inquiry.types";
import { createContactCommand } from "../services/commands/create-contact-command";
import { LabelledField } from "./labelled-field";
import { useInquiriesAction } from "./use-inquiries-action";

interface AddContactDialogProps {
  inquiry: Pick<InquiryDetails, "id" | "name" | "email" | "phone" | "company">;
  onClose: () => void;
}

type CompanyKind = CreateContactInput["company"]["kind"];

const COMPANY_KINDS = ["none", "new", "existing"] as const;

const FIELDS = [
  {
    name: "firstName",
    label: "field-first-name",
    problem: "invalid-first-name",
    type: "text",
  },
  {
    name: "lastName",
    label: "field-last-name",
    problem: "invalid-last-name",
    type: "text",
  },
  {
    name: "email",
    label: "field-email",
    problem: "invalid-email",
    type: "email",
  },
  {
    name: "phone",
    label: "field-phone",
    problem: "invalid-contact-phone",
    type: "tel",
  },
] as const;

const searchCompanies = fetchOptions("/api/contacts/companies/options");

export function AddContactDialog({
  inquiry,
  onClose,
}: AddContactDialogProps): never {
  throw new Error("not implemented");
}
