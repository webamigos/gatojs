"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";
import { DayField } from "@/shared/components/fields/day-field";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import type { FollowUpView } from "../contracts/follow-up.types";
import { closeFollowUpCommand } from "../services/commands/close-follow-up-command";
import { ContactsDialog } from "./contacts-dialog";
import { EntryKindField } from "./entry-kind-field";
import {
  NOTHING_TYPED,
  readDone,
  type DoneFormValues,
  type WrongFields,
} from "./follow-up-form-values";
import { LabelledField } from "./labelled-field";
import { useContactsAction } from "./use-contacts-action";

interface FollowUpDoneDialogProps {
  followUp: FollowUpView;
  onClosed: () => void;
  onChanged: () => void;
  onClose: () => void;
}

export function FollowUpDoneDialog({
  followUp: { id, version },
  onClosed,
  onChanged,
  onClose,
}: FollowUpDoneDialogProps) {
  throw new Error("not implemented");
}
