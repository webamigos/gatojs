"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DayField } from "@/shared/components/fields/day-field";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import { fetchOptions } from "@/shared/lib/options/fetch-options";
import { ENTRY_KINDS, entryKindSchema } from "../contracts/entry.schemas";
import type { EntryView } from "../contracts/entry.types";
import { addEntryCommand } from "../services/commands/add-entry-command";
import { updateEntryCommand } from "../services/commands/update-entry-command";
import { ContactsDialog } from "./contacts-dialog";
import {
  entryValues,
  readEntry,
  type EntryFormValues,
  type EntryParties,
} from "./entry-form-values";
import { LabelledField } from "./labelled-field";
import { useContactsAction } from "./use-contacts-action";

interface EntryDialogProps {
  about: EntryParties;
  entry?: EntryView;
  onChanged: () => void;
  onClose: () => void;
}

const searchPeople = fetchOptions("/api/contacts/people/options");
const searchCompanies = fetchOptions("/api/contacts/companies/options");

export function EntryDialog({
  about,
  entry,
  onChanged,
  onClose,
}: EntryDialogProps) {
  throw new Error("not implemented");
}
