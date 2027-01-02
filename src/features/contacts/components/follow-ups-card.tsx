"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { useConfirmDialog } from "@/shared/components/use-confirm-dialog";
import { rowControlProps, useRowFocus } from "@/shared/hooks/use-row-focus";
import { formatCalendarDay } from "@/shared/lib/timezone";
import type {
  FollowUpChoices,
  FollowUpState,
  FollowUpView,
} from "../contracts/follow-up.types";
import { closeFollowUpCommand } from "../services/commands/close-follow-up-command";
import type { EntryParties } from "./entry-form-values";
import { FollowUpDialog } from "./follow-up-dialog";
import { FollowUpDoneDialog } from "./follow-up-done-dialog";
import { otherParty } from "./other-party";
import { SectionCard } from "./section-card";
import { useContactsAction } from "./use-contacts-action";

// WHY: both take the row away. The names come from the closed list of the focus hook.
const CONTROLS = { done: "archive", cancel: "remove" } as const;

interface FollowUpsCardProps {
  about: EntryParties;
  followUps: readonly FollowUpView[];
  choices: FollowUpChoices | null;
  canManage: boolean;
}

type Opened =
  | { kind: "change"; followUp?: FollowUpView }
  | { kind: "done"; followUp: FollowUpView };

export function FollowUpsCard({
  about,
  followUps,
  choices,
  canManage,
}: FollowUpsCardProps) {
  throw new Error("not implemented");
}

interface FollowUpProps {
  about: EntryParties;
  followUp: FollowUpView;
  canEdit: boolean;
  isLocked: boolean;
  onDone: () => void;
  onChange: () => void;
  onCancel: () => void;
}

const BADGES = {
  overdue: "destructive",
  today: "default",
  later: null,
} as const satisfies Record<FollowUpState, string | null>;


