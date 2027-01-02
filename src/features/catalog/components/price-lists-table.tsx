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
import type { PriceListFilters } from "../contracts/price-list.schemas";
import type { PriceListRow } from "../contracts/price.types";
import { buildPriceListColumns } from "./price-list-columns";

interface PriceListsTableProps {
  result: PaginatedResult<PriceListRow>;
  filters: PriceListFilters;
  canEdit: boolean;
}

function emptyTextKey(
  { archived, search }: PriceListFilters,
  canEdit: boolean,
) {
  if (search !== undefined) {
    return "price-lists-none-found";
  }
  if (archived) {
    return "price-lists-archive-empty";
  }
  return canEdit ? "price-lists-empty" : "price-lists-empty-view";
}

export function PriceListsTable({
  result,
  filters,
  canEdit,
}: PriceListsTableProps) {
  const t = useTranslations("catalog");
  const { archived, search } = filters;
  const { update, setFilter, isPending } = useListUrlParams(
    "/catalog/price-lists",
  );
  const { sorting, onSortingChange } = useListSorting(filters, update);
  const columns = useMemo(
    () => buildPriceListColumns(t, { archived, canEdit }),
    [t, archived, canEdit],
  );
  const ids = useMemo(() => result.items.map(({ id }) => id), [result.items]);
  const { regionRef, rowMayLeave } = useRowFocus(ids);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          label={t("price-lists-search")}
          value={search}
          update={update}
        />
        <ArchivedFilter archived={archived} setFilter={setFilter} />
      </div>
      <ListRegion
        ref={regionRef}
        label={t("price-lists-title")}
        isPending={isPending}
      >
        {result.totalItems === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t(emptyTextKey(filters, canEdit))}
          </p>
        ) : (
          <Card className="py-0">
            <CardContent className="p-0">
              <RowMayLeaveProvider value={rowMayLeave}>
                <DataTable
                  aria-label={t("price-lists-title")}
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
        {result.totalItems > 0 && (
          <ListPagination result={result} update={update} />
        )}
      </ListRegion>
    </div>
  );
}
