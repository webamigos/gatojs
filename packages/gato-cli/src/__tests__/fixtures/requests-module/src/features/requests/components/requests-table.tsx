"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { ArchivedFilter } from "@/shared/components/archive/archived-filter";
import { ListPagination } from "@/shared/components/list/list-pagination";
import { ListRegion } from "@/shared/components/list/list-region";
import { SearchField } from "@/shared/components/list/search-field";
import { useListSorting } from "@/shared/hooks/use-list-sorting";
import { useListUrlParams } from "@/shared/hooks/use-list-url-params";
import { RowMayLeaveProvider, useRowFocus } from "@/shared/hooks/use-row-focus";
import type { PaginatedResult } from "@/shared/types/common";
import type { RequestListFilters } from "../contracts/request-list.schemas";
import type { RequestRow } from "../contracts/request.types";
import { buildRequestColumns } from "./request-columns";

interface RequestsTableProps {
  result: PaginatedResult<RequestRow>;
  filters: RequestListFilters;
  canArchive: boolean;
}

export function RequestsTable({
  result,
  filters,
  canArchive,
}: RequestsTableProps) {
  const t = useTranslations("requests");
  const { archived, search } = filters;
  const { update, setFilter, isPending } = useListUrlParams("/requests");
  const { sorting, onSortingChange } = useListSorting(filters, update);
  const columns = useMemo(
    () => buildRequestColumns(t, { archived, canArchive }),
    [t, archived, canArchive],
  );
  const requestIds = useMemo(
    () => result.items.map(({ id }) => id),
    [result.items],
  );
  const { regionRef, rowMayLeave } = useRowFocus(requestIds);
  const isEmpty = result.totalItems === 0 && search === undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          label={t(archived ? "search-archived" : "search")}
          value={search}
          update={update}
        />
        <ArchivedFilter archived={archived} setFilter={setFilter} />
      </div>
      <ListRegion ref={regionRef} label={t("title")} isPending={isPending}>
        {isEmpty ? (
          <p className="text-sm text-muted-foreground">
            {t(archived ? "empty-archive" : "empty")}
          </p>
        ) : (
          <Card className="py-0">
            <CardContent className="p-0">
              <RowMayLeaveProvider value={rowMayLeave}>
                <DataTable
                  aria-label={t("title")}
                  columns={columns}
                  data={result.items}
                  getRowId={({ id }) => id}
                  sorting={sorting}
                  onSortingChange={onSortingChange}
                  enableMultiSort={false}
                />
              </RowMayLeaveProvider>
            </CardContent>
          </Card>
        )}
        {result.items.length > 0 && (
          <ListPagination result={result} update={update} />
        )}
      </ListRegion>
    </div>
  );
}
