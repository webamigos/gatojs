"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/routing";
import { ListPagination } from "@/shared/components/list/list-pagination";
import { ListRegion } from "@/shared/components/list/list-region";
import { useListUrlParams } from "@/shared/hooks/use-list-url-params";
import { rowControlProps, useRowFocus } from "@/shared/hooks/use-row-focus";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { formatCalendarDay } from "@/shared/lib/timezone";
import type { PaginatedResult } from "@/shared/types/common";
import type { FollowUpListFilters } from "../contracts/follow-up-list.schemas";
import type { FollowUpCounts, FollowUpRow } from "../contracts/follow-up.types";
import { FollowUpDoneDialog } from "./follow-up-done-dialog";
import { FollowUpFilters } from "./follow-up-filters";
import { FOLLOW_UP_BADGES } from "./follow-up-badges";
import { phoneHref } from "./phone-href";

// WHY: "Done" takes the row away. The name comes from the closed list of the focus hook.
const DONE = "archive";

interface FollowUpListProps {
  result: PaginatedResult<FollowUpRow>;
  counts: FollowUpCounts;
  filters: FollowUpListFilters;
  people: readonly SelectOption[];
  userId: string;
  canEdit: boolean;
}

export function FollowUpList({
  result,
  counts,
  filters,
  people,
  userId,
  canEdit,
}: FollowUpListProps) {
  const t = useTranslations("contacts");
  const router = useRouter();
  const { update, setFilter, isPending } = useListUrlParams(
    "/contacts/follow-ups",
  );
  const [done, setDone] = useState<FollowUpRow | null>(null);
  const ids = useMemo(() => result.items.map(({ id }) => id), [result.items]);
  const { regionRef, rowMayLeave } = useRowFocus(ids);
  const isNarrowed =
    filters.reason !== undefined || filters.state !== undefined;

  function clear() {
    update((params) => {
      for (const key of ["reason", "state", "page"]) {
        params.delete(key);
      }
    });
  }

  return (
    <div className="space-y-6">
      <FollowUpFilters
        filters={filters}
        counts={counts}
        people={people}
        userId={userId}
        setFilter={setFilter}
      />
      <ListRegion
        ref={regionRef}
        label={t("follow-ups-title")}
        isPending={isPending}
      >
        {isNarrowed && (
          <Button
            type="button"
            variant="outline"
            size="toolbar"
            onClick={clear}
          >
            {t("filters-clear")}
          </Button>
        )}
        {result.totalItems === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t(isNarrowed ? "follow-ups-none-found" : "follow-ups-none")}
          </p>
        ) : (
          <>
            <ol
              aria-label={t("follow-ups-title")}
              className="max-sm:space-y-3 sm:divide-y sm:rounded-xl sm:border sm:bg-card"
            >
              {result.items.map((followUp) => (
                <Row
                  key={followUp.id}
                  followUp={followUp}
                  canEdit={canEdit}
                  onDone={() => setDone(followUp)}
                />
              ))}
            </ol>
            <ListPagination result={result} update={update} />
          </>
        )}
      </ListRegion>
      {done !== null && (
        <FollowUpDoneDialog
          followUp={done}
          onClosed={() => {
            rowMayLeave(done.id, DONE);
            router.refresh();
          }}
          onChanged={() => router.refresh()}
          onClose={() => setDone(null)}
        />
      )}
    </div>
  );
}

interface RowProps {
  followUp: FollowUpRow;
  canEdit: boolean;
  onDone: () => void;
}

function Row({ followUp, canEdit, onDone }: RowProps) {
  const t = useTranslations("contacts");
  const locale = useLocale();
  const { id, dueOn, state, company, person, phone, reason, note, assignee } =
    followUp;
  const day = formatCalendarDay(dueOn, locale);
  const badge = FOLLOW_UP_BADGES[state];
  const parties = [
    company && { ...company, href: `/contacts/companies/${company.id}` },
    person && { ...person, href: `/contacts/people/${person.id}` },
  ].filter((party) => party !== null);
  const name = [day, ...parties.map((party) => party.name)].join(", ");

  return (
    <li className="flex flex-col gap-3 p-4 max-sm:rounded-xl max-sm:border max-sm:bg-card sm:flex-row sm:items-start sm:gap-4">
      <div className="flex items-center gap-2 text-sm sm:w-32 sm:flex-col sm:items-start sm:gap-1">
        <time dateTime={dueOn} className="font-medium">
          {day}
        </time>
        {badge && <Badge variant={badge}>{t(`follow-up-${state}`)}</Badge>}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-3">
          {parties.map((party) => (
            <Link
              key={party.href}
              href={party.href}
              className="inline-flex items-center font-medium wrap-anywhere underline underline-offset-4 max-sm:min-h-11"
            >
              {party.name}
            </Link>
          ))}
          {phone !== null && <Phone phone={phone} />}
        </div>
        <p className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
          {reason && <span className="wrap-anywhere">{reason.name}</span>}
          <span className="wrap-anywhere">
            {assignee?.name ?? t("follow-up-nobody")}
          </span>
        </p>
        {note !== null && (
          <p className="text-sm wrap-anywhere whitespace-pre-line">{note}</p>
        )}
      </div>
      {canEdit && (
        <Button
          type="button"
          size="toolbar"
          className="max-sm:w-full"
          {...rowControlProps(DONE, id)}
          aria-label={t("action-of", { action: t("done"), name })}
          onClick={onDone}
        >
          {t("done")}
        </Button>
      )}
    </li>
  );
}

function Phone({ phone }: { phone: string }) {
  const href = phoneHref(phone);
  return href === null ? (
    <span className="text-sm">{phone}</span>
  ) : (
    <a
      href={href}
      className="inline-flex items-center text-sm underline underline-offset-4 max-sm:min-h-11"
    >
      {phone}
    </a>
  );
}
