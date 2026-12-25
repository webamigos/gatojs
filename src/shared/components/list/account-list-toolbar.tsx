"use client";

import { startTransition, useOptimistic, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/shared/components/list/search-field";
import {
  FILTER_ALL,
  type ListUrlParams,
} from "@/shared/hooks/use-list-url-params";

const STATUS_FILTERS = [FILTER_ALL, "suspended"] as const;

type StatusFilter = (typeof STATUS_FILTERS)[number];

export interface AccountListToolbarProps extends Pick<
  ListUrlParams,
  "update" | "setFilter"
> {
  "data-slot"?: string;
  searchLabel: string;
  statusLabels: Record<StatusFilter, string>;
  filters: { search: string | undefined; status: "suspended" | undefined };
  children: ReactNode;
}

export function AccountListToolbar({
  "data-slot": dataSlot = "account-list-toolbar",
  searchLabel,
  statusLabels,
  filters,
  update,
  setFilter,
  children,
}: AccountListToolbarProps) {
  const [selectedStatus, setSelectedStatus] = useOptimistic<StatusFilter>(
    filters.status ?? FILTER_ALL,
  );

  function selectStatus(status: StatusFilter) {
    startTransition(() => {
      setSelectedStatus(status);
      setFilter("status", status);
    });
  }

  return (
    <div
      data-slot={dataSlot}
      className="flex flex-wrap items-center justify-between gap-2"
    >
      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <SearchField
          label={searchLabel}
          value={filters.search}
          update={update}
        />
        {STATUS_FILTERS.map((status) => (
          <Button
            key={status}
            type="button"
            size="toolbar"
            variant={selectedStatus === status ? "secondary" : "outline"}
            aria-pressed={selectedStatus === status}
            onClick={() => selectStatus(status)}
          >
            {statusLabels[status]}
          </Button>
        ))}
      </div>
      {children}
    </div>
  );
}
