"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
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
  const t = useTranslations("contacts");
  const router = useRouter();
  const { send, code, forgetCode, isBusy, dialog } = useContactsAction();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const [opened, setOpened] = useState<Opened | null>(null);
  const ids = useMemo(() => followUps.map(({ id }) => id), [followUps]);
  const { regionRef, rowMayLeave } = useRowFocus(ids);
  const reload = () => router.refresh();
  const close = () => setOpened(null);

  async function cancel({ id, version }: FollowUpView): Promise<void> {
    const isSure = await confirm({
      title: t("follow-up-cancel-title"),
      description: t("follow-up-cancel-description"),
      action: t("follow-up-cancel"),
      destructive: true,
    });
    if (isSure) {
      rowMayLeave(id, CONTROLS.cancel);
      const input = { id, version, outcome: "cancelled" as const };
      await send(closeFollowUpCommand, input, () => {
        toast.success(t("follow-up-cancelled"));
        reload();
      });
    }
  }

  return (
    <SectionCard
      title={t("follow-ups-title")}
      action={
        choices !== null && (
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpened({ kind: "change" })}
          >
            {t("follow-up-add")}
          </Button>
        )
      }
    >
      <div ref={regionRef} tabIndex={-1} className="space-y-4 outline-none">
        <RecordChangedNotice
          code={code}
          onReload={() => {
            forgetCode();
            reload();
          }}
        />
        {followUps.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("follow-ups-empty")}
          </p>
        ) : (
          <ol className="divide-y" aria-label={t("follow-ups-title")}>
            {followUps.map((followUp) => (
              <FollowUp
                key={followUp.id}
                about={about}
                followUp={followUp}
                canEdit={choices !== null}
                isLocked={isBusy}
                onDone={() => setOpened({ kind: "done", followUp })}
                onChange={() => setOpened({ kind: "change", followUp })}
                onCancel={() => void cancel(followUp)}
              />
            ))}
          </ol>
        )}
        {canManage && (
          <Link
            href="/contacts/follow-up-reasons"
            className="text-sm underline underline-offset-4"
          >
            {t("reasons-change")}
          </Link>
        )}
      </div>
      {opened?.kind === "change" && choices !== null && (
        <FollowUpDialog
          about={about}
          followUp={opened.followUp}
          choices={choices}
          onChanged={reload}
          onClose={close}
        />
      )}
      {opened?.kind === "done" && (
        <FollowUpDoneDialog
          followUp={opened.followUp}
          onClosed={() => {
            rowMayLeave(opened.followUp.id, CONTROLS.done);
            reload();
          }}
          onChanged={reload}
          onClose={close}
        />
      )}
      {confirmDialog}
      {dialog}
    </SectionCard>
  );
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

function FollowUp({
  about,
  followUp,
  canEdit,
  isLocked,
  onDone,
  onChange,
  onCancel,
}: FollowUpProps) {
  const t = useTranslations("contacts");
  const locale = useLocale();
  const { id, dueOn, state, reason, note, assignee } = followUp;
  const day = formatCalendarDay(dueOn, locale);
  const other = otherParty(about, followUp);
  const badge = BADGES[state];
  const name = [day, reason?.name].filter(Boolean).join(", ");
  return (
    <li className="space-y-2 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <time dateTime={dueOn} className="font-medium text-foreground">
          {day}
        </time>
        {badge && <Badge variant={badge}>{t(`follow-up-${state}`)}</Badge>}
        {reason && <span className="wrap-anywhere">{reason.name}</span>}
        <span className="wrap-anywhere">
          {assignee?.name ?? t("follow-up-nobody")}
        </span>
        {other && (
          <Link
            href={other.href}
            className="wrap-anywhere underline underline-offset-4"
          >
            {other.name}
          </Link>
        )}
      </div>
      {note !== null && (
        <p className="wrap-anywhere whitespace-pre-line">{note}</p>
      )}
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={isLocked}
            {...rowControlProps(CONTROLS.done, id)}
            aria-label={t("action-of", { action: t("done"), name })}
            onClick={onDone}
          >
            {t("done")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLocked}
            aria-label={t("action-of", { action: t("change"), name })}
            onClick={onChange}
          >
            {t("change")}
          </Button>
          <BusyButton
            type="button"
            variant="outline"
            size="sm"
            disabled={isLocked}
            {...rowControlProps(CONTROLS.cancel, id)}
            aria-label={t("action-of", { action: t("follow-up-cancel"), name })}
            onClick={onCancel}
          >
            {t("follow-up-cancel")}
          </BusyButton>
        </div>
      )}
    </li>
  );
}
