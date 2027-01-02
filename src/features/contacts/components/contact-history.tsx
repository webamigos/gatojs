"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import { useConfirmDialog } from "@/shared/components/use-confirm-dialog";
import { rowControlProps, useRowFocus } from "@/shared/hooks/use-row-focus";
import { formatDateTime } from "@/shared/lib/timezone";
import type { EntryPage, EntryView } from "../contracts/entry.types";
import { deleteEntryCommand } from "../services/commands/delete-entry-command";
import { EntryDialog } from "./entry-dialog";
import type { EntryParties } from "./entry-form-values";
import { fetchEntries } from "./fetch-entries";
import { SectionCard } from "./section-card";
import { useContactsAction } from "./use-contacts-action";

interface ContactHistoryProps {
  about: EntryParties;
  page: EntryPage;
  canEdit: boolean;
}

interface OlderEntries extends EntryPage {
  after: string;
}

export function ContactHistory({ about, page, canEdit }: ContactHistoryProps) {
  throw new Error("not implemented");
}

interface EntryProps {
  about: EntryParties;
  entry: EntryView;
  canEdit: boolean;
  isLocked: boolean;
  onChange: () => void;
  onRemove: () => void;
}




