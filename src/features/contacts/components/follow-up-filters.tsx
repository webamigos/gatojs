"use client";

import { useId, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import type { ListUrlParams } from "@/shared/hooks/use-list-url-params";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { cn } from "@/shared/lib/utils";
import {
  ASSIGNEE_EVERYONE,
  ASSIGNEE_MINE,
  ASSIGNEE_NOBODY,
  FOLLOW_UP_STATES,
  NO_REASON,
  type FollowUpListFilters,
} from "../contracts/follow-up-list.schemas";
import type { FollowUpCounts } from "../contracts/follow-up.types";

interface FollowUpFiltersProps {
  filters: FollowUpListFilters;
  counts: FollowUpCounts;
  people: readonly SelectOption[];
  userId: string;
  setFilter: ListUrlParams["setFilter"];
}

export function FollowUpFilters({
  filters: { assignee, reason, state },
  counts,
  people,
  userId,
  setFilter,
}: FollowUpFiltersProps) {
  const t = useTranslations("contacts");
  const locale = useLocale();
  const chips = [
    ...counts.reasons,
    { id: NO_REASON, name: t("filter-no-reason"), count: counts.withoutReason },
  ].filter(({ id, count }) => count > 0 || id === reason);
  const assignees = [
    { value: ASSIGNEE_MINE, label: t("filter-assignee-mine") },
    { value: ASSIGNEE_EVERYONE, label: t("filter-assignee-everyone") },
    { value: ASSIGNEE_NOBODY, label: t("follow-up-nobody") },
    ...people.filter(({ value }) => value !== userId),
  ];

  return (
    <div className="space-y-4">
      <SearchableSelect
        aria-label={t("filter-assignee")}
        placeholder={t("filter-assignee-mine")}
        value={assignee === userId ? ASSIGNEE_MINE : assignee}
        onChange={(next) =>
          setFilter("assignee", next === ASSIGNEE_MINE ? null : next)
        }
        options={assignees}
        className="w-full sm:w-56"
      />
      <FilterGroup
        label={t("filter-state")}
        className="grid grid-cols-3 gap-2 sm:max-w-xl sm:gap-4"
      >
        {FOLLOW_UP_STATES.map((choice) => (
          <Button
            key={choice}
            type="button"
            variant="outline"
            aria-pressed={state === choice}
            className={cn(
              "h-auto flex-col items-start gap-1 p-3 whitespace-normal sm:p-4",
              state === choice && "border-primary ring-1 ring-primary",
            )}
            onClick={() => setFilter("state", state === choice ? null : choice)}
          >
            <span className="text-sm font-normal text-muted-foreground">
              {t(`follow-ups-${choice}`)}
            </span>
            <span
              className={cn(
                "text-2xl font-semibold tabular-nums",
                choice === "overdue" &&
                  counts.states.overdue > 0 &&
                  "text-destructive",
              )}
            >
              {counts.states[choice].toLocaleString(locale)}
            </span>
          </Button>
        ))}
      </FilterGroup>
      {chips.length > 0 && (
        <FilterGroup
          label={t("filter-reason")}
          className="flex flex-wrap gap-2"
        >
          {chips.map(({ id, name, count }) => (
            <Button
              key={id}
              type="button"
              variant={id === reason ? "default" : "outline"}
              size="toolbar"
              aria-pressed={id === reason}
              className="max-w-full rounded-full"
              onClick={() => setFilter("reason", id === reason ? null : id)}
            >
              <span className="truncate">{name}</span>
              <span className="tabular-nums">
                {count.toLocaleString(locale)}
              </span>
            </Button>
          ))}
        </FilterGroup>
      )}
    </div>
  );
}

function FilterGroup({
  label,
  className,
  children,
}: {
  label: string;
  className: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="space-y-2">
      <p id={id} className="text-sm font-medium">
        {label}
      </p>
      <div className={className}>{children}</div>
    </div>
  );
}
