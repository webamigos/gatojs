"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { assignInquiryCommand } from "../services/commands/assign-inquiry-command";
import { LabelledField } from "./labelled-field";
import { useInquiriesAction } from "./use-inquiries-action";

interface OwnerFieldProps {
  inquiryId: string;
  owner: SelectOption | null;
  members: readonly SelectOption[];
}

export function OwnerField({
  inquiryId,
  owner,
  members,
}: OwnerFieldProps): never {
  throw new Error("not implemented");
}
