"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { ListPagination } from "@/shared/components/list/list-pagination";
import { ListRegion } from "@/shared/components/list/list-region";
import { SearchField } from "@/shared/components/list/search-field";
import { useListSorting } from "@/shared/hooks/use-list-sorting";
import { useListUrlParams } from "@/shared/hooks/use-list-url-params";
import type { SelectOption } from "@/shared/lib/options/select-option";
import type { PaginatedResult } from "@/shared/types/common";
import {
  STATUS_FILTERS,
  type InquiryListFilters,
} from "../contracts/inquiry-list.schemas";
import type { InquiryRow } from "../contracts/inquiry.types";
import { buildInquiryColumns } from "./inquiry-columns";

interface InquiriesTableProps {
  result: PaginatedResult<InquiryRow>;
  filters: InquiryListFilters;
  members: readonly SelectOption[];
  forms: readonly SelectOption[];
}

export function InquiriesTable({
  result,
  filters,
  members,
  forms,
}: InquiriesTableProps) {
  const t = useTranslations("inquiries");
  const { search, status, ownerId, formId } = filters;
  const { update, setFilter, isPending } = useListUrlParams("/inquiries");
  const { sorting, onSortingChange } = useListSorting(filters, update);
  const columns = useMemo(() => buildInquiryColumns(t), [t]);
  const isFiltered = [search, status, ownerId, formId].some(
    (filter) => filter !== undefined,
  );

  // WHY: the filter of the hook reads "all" as no filter, and here it is one of the choices.
  function filterByStatus(next: string | null) {
    update((params) => {
      if (next === null) {
        params.delete("status");
      } else {
        params.set("status", next);
      }
      params.delete("page");
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          label={t("inquiries-search")}
          value={search}
          update={update}
        />
        <SearchableSelect
          aria-label={t("col-status")}
          placeholder={t("filter-status-open")}
          value={status ?? null}
          onChange={filterByStatus}
          options={STATUS_FILTERS.map((value) => ({
            value,
            label:
              value === "all" ? t("filter-status-all") : t(`status-${value}`),
          }))}
          className="w-full sm:w-52"
        />
        <SearchableSelect
          aria-label={t("col-owner")}
          placeholder={t("filter-owner-all")}
          value={ownerId ?? null}
          onChange={(next) => setFilter("ownerId", next ?? undefined)}
          options={members}
          className="w-full sm:w-48"
        />
        {forms.length > 1 && (
          <SearchableSelect
            aria-label={t("col-form")}
            placeholder={t("filter-form-all")}
            value={formId ?? null}
            onChange={(next) => setFilter("formId", next ?? undefined)}
            options={forms}
            className="w-full sm:w-52"
          />
        )}
      </div>
      <ListRegion label={t("inquiries-title")} isPending={isPending}>
        {result.totalItems === 0 ? (
          <p className="text-sm text-muted-foreground">
            {isFiltered ? t("inquiries-none-found") : t("inquiries-empty")}
          </p>
        ) : (
          <>
            <Card className="py-0">
              <CardContent className="p-0">
                <DataTable
                  aria-label={t("inquiries-title")}
                  columns={columns}
                  data={result.items}
                  getRowId={({ id }) => id}
                  sorting={sorting}
                  onSortingChange={onSortingChange}
                  enableMultiSort={false}
                />
              </CardContent>
            </Card>
            <ListPagination result={result} update={update} />
          </>
        )}
      </ListRegion>
    </div>
  );
}
