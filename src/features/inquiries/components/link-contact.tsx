"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/routing";
import type { ContactMatch, InquiryDetails } from "../contracts/inquiry.types";
import { linkContactCommand } from "../services/commands/link-contact-command";
import { AddContactDialog } from "./add-contact-dialog";
import { useInquiriesAction } from "./use-inquiries-action";

interface LinkContactProps {
  inquiry: Pick<InquiryDetails, "id" | "name" | "email" | "phone" | "company">;
  matches: readonly ContactMatch[];
}

export function LinkContact({ inquiry, matches }: LinkContactProps): never {
  throw new Error("not implemented");
}
