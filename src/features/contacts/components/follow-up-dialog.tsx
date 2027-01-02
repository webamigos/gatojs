"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";
import { DayField } from "@/shared/components/fields/day-field";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import type {
  FollowUpChoices,
  FollowUpView,
} from "../contracts/follow-up.types";
import { addFollowUpCommand } from "../services/commands/add-follow-up-command";
import { updateFollowUpCommand } from "../services/commands/update-follow-up-command";
import { ContactsDialog } from "./contacts-dialog";
import type { EntryParties } from "./entry-form-values";
import {
  followUpValues,
  readFollowUp,
  type FollowUpFormValues,
  type WrongFields,
} from "./follow-up-form-values";
import { LabelledField } from "./labelled-field";
import { useContactsAction } from "./use-contacts-action";

interface FollowUpDialogProps {
  about: EntryParties;
  followUp?: FollowUpView;
  choices: FollowUpChoices;
  onChanged: () => void;
  onClose: () => void;
}



export function FollowUpDialog({
  about,
  followUp,
  choices: { reasons, people, userId },
  onChanged,
  onClose,
}: FollowUpDialogProps) {
  throw new Error("not implemented");
}
