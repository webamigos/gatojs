"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button-variants";
import { Card, CardContent } from "@/components/ui/card";
import { Link, useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import {
  useConfirmDialog,
  type ConfirmQuestion,
} from "@/shared/components/use-confirm-dialog";
import type { InquiryFormRow } from "../contracts/form.types";
import { changeFormAddressCommand } from "../services/commands/change-form-address-command";
import { closeFormCommand } from "../services/commands/close-form-command";
import { openFormCommand } from "../services/commands/open-form-command";
import { FormAddress } from "./form-address";
import { useInquiriesAction } from "./use-inquiries-action";

export function FormsList({
  forms,
}: {
  forms: readonly InquiryFormRow[];
}): never {
  throw new Error("not implemented");
}
