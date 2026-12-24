"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { ListPagination } from "@/shared/components/list/list-pagination";
import { ListRegion } from "@/shared/components/list/list-region";
import { SearchField } from "@/shared/components/list/search-field";
import { useListSorting } from "@/shared/hooks/use-list-sorting";
import { useListUrlParams } from "@/shared/hooks/use-list-url-params";
import type { PaginatedResult } from "@/shared/types/common";
import type { RequestListFilters } from "../contracts/request-list.schemas";
import type { RequestRow } from "../contracts/request.types";
import { buildRequestColumns } from "./request-columns";

interface RequestsTableProps {
  result: PaginatedResult<RequestRow>;
  filters: RequestListFilters;
}

export function RequestsTable({ result, filters }: RequestsTableProps) {
  const t = useTranslations("requests");
  const { update, isPending } = useListUrlParams("/requests");
  const { sorting, onSortingChange } = useListSorting(filters, update);
  const columns = useMemo(() => buildRequestColumns(t), [t]);

  if (result.totalItems === 0 && filters.search === undefined) {
    return <p className="text-sm text-muted-foreground">{t("empty")}</p>;
  }

  return (
    <div className="space-y-4">
      <SearchField label={t("search")} value={filters.search} update={update} />
      <ListRegion label={t("title")} isPending={isPending}>
        <Card className="py-0">
          <CardContent className="p-0">
            <DataTable
              aria-label={t("title")}
              columns={columns}
              data={result.items}
              getRowId={({ id }) => id}
              sorting={sorting}
              onSortingChange={onSortingChange}
              enableMultiSort={false}
            />
          </CardContent>
        </Card>
        {result.items.length > 0 && (
          <ListPagination result={result} update={update} />
        )}
      </ListRegion>
    </div>
  );
}
