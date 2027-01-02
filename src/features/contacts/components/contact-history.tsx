"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useConfirmDialog } from "@/shared/components/use-confirm-dialog";
import { rowControlProps, useRowFocus } from "@/shared/hooks/use-row-focus";
import { formatDateTime } from "@/shared/lib/timezone";
import type { EntryPage, EntryView } from "../contracts/entry.types";
import type { FollowUpChoices } from "../contracts/follow-up.types";
import { deleteEntryCommand } from "../services/commands/delete-entry-command";
import { EntryDialog } from "./entry-dialog";
import type { EntryParties } from "./entry-form-values";
import { fetchEntries } from "./fetch-entries";
import { otherParty } from "./other-party";
import { SectionCard } from "./section-card";
import { useContactsAction } from "./use-contacts-action";

interface ContactHistoryProps {
  about: EntryParties;
  page: EntryPage;
  choices: FollowUpChoices | null;
}

interface OlderEntries extends EntryPage {
  after: string;
}

// WHY: an entry moved to an older day between two requests comes back with the older ones.
function eachOnce(entries: EntryView[]): EntryView[] {
  return [...new Map(entries.map((entry) => [entry.id, entry])).values()];
}

export function ContactHistory({ about, page, choices }: ContactHistoryProps) {
  const canEdit = choices !== null;
  const t = useTranslations("contacts");
  const te = useTranslations("errors");
  const router = useRouter();
  const { send, code, forgetCode, isBusy, dialog } = useContactsAction();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const [opened, setOpened] = useState<{ entry?: EntryView } | null>(null);
  const [loaded, setLoaded] = useState<OlderEntries | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // WHY: older entries follow the end of the first page. When it moves, they would leave a gap.
  const older = loaded?.after === page.nextCursor ? loaded : null;
  const entries = useMemo(
    () => eachOnce([...page.entries, ...(older?.entries ?? [])]),
    [page.entries, older],
  );
  const nextCursor = older === null ? page.nextCursor : older.nextCursor;
  const ids = useMemo(() => entries.map(({ id }) => id), [entries]);
  const { regionRef, rowMayLeave } = useRowFocus(ids);

  function reload() {
    setLoaded(null);
    router.refresh();
  }

  async function showOlder(cursor: string): Promise<void> {
    setIsLoading(true);
    try {
      const next = await fetchEntries(about, cursor);
      setLoaded({
        after: older?.after ?? cursor,
        entries: [...(older?.entries ?? []), ...next.entries],
        nextCursor: next.nextCursor,
      });
    } catch {
      toast.error(te("connection"));
    } finally {
      setIsLoading(false);
    }
  }

  async function remove({ id, version }: EntryView): Promise<void> {
    const isSure = await confirm({
      title: t("entry-delete-title"),
      description: t("entry-delete-description"),
      action: t("delete"),
      destructive: true,
    });
    if (isSure) {
      rowMayLeave(id, "remove");
      await send(deleteEntryCommand, { id, version }, () => {
        toast.success(t("entry-deleted"));
        reload();
      });
    }
  }

  return (
    <SectionCard
      title={t("history-title")}
      action={
        canEdit && (
          <Button type="button" variant="outline" onClick={() => setOpened({})}>
            {t("entry-add")}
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
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {canEdit ? t("history-empty") : t("history-empty-view")}
          </p>
        ) : (
          <ol className="divide-y" aria-label={t("history-title")}>
            {entries.map((entry) => (
              <Entry
                key={entry.id}
                about={about}
                entry={entry}
                canEdit={canEdit && entry.canChange}
                isLocked={isBusy}
                onChange={() => setOpened({ entry })}
                onRemove={() => void remove(entry)}
              />
            ))}
          </ol>
        )}
        {nextCursor !== null && (
          <BusyButton
            type="button"
            variant="outline"
            busy={isLoading}
            onClick={() => void showOlder(nextCursor)}
          >
            {t("history-older")}
          </BusyButton>
        )}
      </div>
      {opened !== null && choices !== null && (
        <EntryDialog
          about={about}
          choices={choices}
          entry={opened.entry}
          onChanged={reload}
          onClose={() => setOpened(null)}
        />
      )}
      {confirmDialog}
      {dialog}
    </SectionCard>
  );
}

interface EntryProps {
  about: EntryParties;
  entry: EntryView;
  canEdit: boolean;
  isLocked: boolean;
  onChange: () => void;
  onRemove: () => void;
}

function Entry({
  about,
  entry,
  canEdit,
  isLocked,
  onChange,
  onRemove,
}: EntryProps) {
  const t = useTranslations("contacts");
  const locale = useLocale();
  const timeZone = useTimezone();
  const { id, kind, text, occurredAt, authorName } = entry;
  const day = formatDateTime(new Date(occurredAt), { timeZone, locale });
  const other = otherParty(about, entry);
  const name = `${t(`entry-${kind}`)}, ${day}`;
  return (
    <li className="space-y-2 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <Badge variant="secondary">{t(`entry-${kind}`)}</Badge>
        <time dateTime={occurredAt}>{day}</time>
        <span className="wrap-anywhere">{authorName}</span>
        {other && (
          <Link
            href={other.href}
            className="wrap-anywhere underline underline-offset-4"
          >
            {other.name}
          </Link>
        )}
      </div>
      <p className="wrap-anywhere whitespace-pre-line">{text}</p>
      {canEdit && (
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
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
            {...rowControlProps("remove", id)}
            aria-label={t("action-of", { action: t("delete"), name })}
            onClick={onRemove}
          >
            {t("delete")}
          </BusyButton>
        </div>
      )}
    </li>
  );
}
