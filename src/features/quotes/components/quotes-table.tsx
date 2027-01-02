"use client";

import { useId, useMemo } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ArchivedFilter } from "@/shared/components/archive/archived-filter";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { ListPagination } from "@/shared/components/list/list-pagination";
import { ListRegion } from "@/shared/components/list/list-region";
import { SearchField } from "@/shared/components/list/search-field";
import { useListSorting } from "@/shared/hooks/use-list-sorting";
import { useListUrlParams } from "@/shared/hooks/use-list-url-params";
import { RowMayLeaveProvider, useRowFocus } from "@/shared/hooks/use-row-focus";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { fetchOptions } from "@/shared/lib/options/fetch-options";
import type { PaginatedResult } from "@/shared/types/common";
import { BUYER_KINDS } from "../contracts/buyer-kind";
import type { QuoteListFilters } from "../contracts/quote-list.schemas";
import { QUOTE_STATUSES } from "../contracts/quote-status";
import type { QuoteRow } from "../contracts/quote.types";
import { BUYER_LABELS } from "./buyer-labels";
import { buildQuoteColumns } from "./quote-columns";

interface QuotesTableProps {
  result: PaginatedResult<QuoteRow>;
  filters: QuoteListFilters;
  owners: readonly SelectOption[];
  company: SelectOption | null;
  canEdit: boolean;
}

const searchCompanies = fetchOptions("/api/contacts/companies/options");

function emptyTextKey(
  {
    archived,
    search,
    status,
    ownerId,
    companyId,
    buyer,
    endsSoon,
  }: QuoteListFilters,
  canEdit: boolean,
) {
  const isFiltered =
    endsSoon ||
    [search, status, ownerId, companyId, buyer].some(
      (filter) => filter !== undefined,
    );
  if (isFiltered) {
    return "quotes-none-found";
  }
  if (archived) {
    return "quotes-archive-empty";
  }
  return canEdit ? "quotes-empty" : "quotes-empty-view";
}

export function QuotesTable({
  result,
  filters,
  owners,
  company,
  canEdit,
}: QuotesTableProps) {
  const t = useTranslations("quotes");
  const endsSoonId = useId();
  const { archived, search, status, ownerId, companyId, buyer, endsSoon } =
    filters;
  const { update, setFilter, isPending } = useListUrlParams("/quotes");
  const { sorting, onSortingChange } = useListSorting(filters, update);
  const columns = useMemo(
    () => buildQuoteColumns(t, { archived, canEdit }),
    [t, archived, canEdit],
  );
  const ids = useMemo(() => result.items.map(({ id }) => id), [result.items]);
  const { regionRef, rowMayLeave } = useRowFocus(ids);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          label={t("quotes-search")}
          value={search}
          update={update}
        />
        <SearchableSelect
          aria-label={t("col-status")}
          placeholder={t("filter-status-all")}
          value={status ?? null}
          onChange={(next) => setFilter("status", next ?? undefined)}
          options={QUOTE_STATUSES.map((value) => ({
            value,
            label: t(`status-${value}`),
          }))}
          className="w-full sm:w-48"
        />
        <SearchableSelect
          aria-label={t("field-buyer-kind")}
          placeholder={t("filter-buyer-all")}
          value={buyer ?? null}
          onChange={(next) => setFilter("buyer", next ?? undefined)}
          options={BUYER_KINDS.map((value) => ({
            value,
            label: t(BUYER_LABELS[value]),
          }))}
          className="w-full sm:w-56"
        />
        <SearchableSelect
          aria-label={t("col-company")}
          placeholder={t("filter-company-all")}
          value={companyId ?? null}
          selected={company}
          onChange={(next) => setFilter("companyId", next ?? undefined)}
          search={searchCompanies}
          className="w-full sm:w-48"
        />
        <SearchableSelect
          aria-label={t("col-owner")}
          placeholder={t("filter-owner-all")}
          value={ownerId ?? null}
          onChange={(next) => setFilter("ownerId", next ?? undefined)}
          options={owners}
          className="w-full sm:w-48"
        />
        <div className="flex items-center gap-2">
          <Switch
            id={endsSoonId}
            checked={endsSoon}
            onCheckedChange={(next) =>
              setFilter("endsSoon", next ? "true" : undefined)
            }
          />
          <Label htmlFor={endsSoonId}>{t("filter-ends-soon")}</Label>
        </div>
        <ArchivedFilter archived={archived} setFilter={setFilter} />
      </div>
      <ListRegion
        ref={regionRef}
        label={t("quotes-title")}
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
                  aria-label={t("quotes-title")}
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
