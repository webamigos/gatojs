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
import type { ProductListFilters } from "../contracts/product-list.schemas";
import type { ProductRow } from "../contracts/catalog.types";
import { buildProductColumns } from "./product-columns";

interface ProductsTableProps {
  result: PaginatedResult<ProductRow>;
  filters: ProductListFilters;
  canEdit: boolean;
}

function emptyTextKey(
  { archived, search }: ProductListFilters,
  canEdit: boolean,
) {
  if (search !== undefined) {
    return "products-none-found";
  }
  if (archived) {
    return "products-archive-empty";
  }
  return canEdit ? "products-empty" : "products-empty-view";
}

export function ProductsTable({
  result,
  filters,
  canEdit,
}: ProductsTableProps) {
  const t = useTranslations("catalog");
  const { archived, search } = filters;
  const { update, setFilter, isPending } =
    useListUrlParams("/catalog/products");
  const { sorting, onSortingChange } = useListSorting(filters, update);
  const columns = useMemo(
    () => buildProductColumns(t, { archived, canEdit }),
    [t, archived, canEdit],
  );
  const ids = useMemo(() => result.items.map(({ id }) => id), [result.items]);
  const { regionRef, rowMayLeave } = useRowFocus(ids);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          label={t("products-search")}
          value={search}
          update={update}
        />
        <ArchivedFilter archived={archived} setFilter={setFilter} />
      </div>
      <ListRegion
        ref={regionRef}
        label={t("products-title")}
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
                  aria-label={t("products-title")}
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
