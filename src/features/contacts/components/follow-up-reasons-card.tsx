"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BusyButton } from "@/shared/components/busy-button";
import { rowControlProps, useRowFocus } from "@/shared/hooks/use-row-focus";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/routing";
import { useConfirmDialog } from "@/shared/components/use-confirm-dialog";
import { saveFollowUpReasonSchema } from "../contracts/follow-up.schemas";
import type { FollowUpReasonRow } from "../contracts/follow-up.types";
import { addFollowUpReasonsCommand } from "../services/commands/add-follow-up-reasons-command";
import { deleteFollowUpReasonCommand } from "../services/commands/delete-follow-up-reason-command";
import { saveFollowUpReasonCommand } from "../services/commands/save-follow-up-reason-command";
import { ContactsDialog } from "./contacts-dialog";
import { LabelledField } from "./labelled-field";
import { SectionCard } from "./section-card";
import { useContactsAction } from "./use-contacts-action";

const USUAL_REASONS = [
  "reason-quote-sent",
  "reason-no-answer",
  "reason-asked-later",
  "reason-decision",
] as const;

interface FollowUpReasonsCardProps {
  reasons: readonly FollowUpReasonRow[];
  canManage: boolean;
}



export function FollowUpReasonsCard({
  reasons,
  canManage,
}: FollowUpReasonsCardProps) {
  throw new Error("not implemented");
}
