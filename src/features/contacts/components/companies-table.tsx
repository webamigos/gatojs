"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { ArchivedFilter } from "@/shared/components/archive/archived-filter";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { ListPagination } from "@/shared/components/list/list-pagination";
import { ListRegion } from "@/shared/components/list/list-region";
import { SearchField } from "@/shared/components/list/search-field";
import { useListSorting } from "@/shared/hooks/use-list-sorting";
import { useListUrlParams } from "@/shared/hooks/use-list-url-params";
import { RowMayLeaveProvider, useRowFocus } from "@/shared/hooks/use-row-focus";
import type { SelectOption } from "@/shared/lib/options/select-option";
import type { PaginatedResult } from "@/shared/types/common";
import type { CompanyListFilters } from "../contracts/company-list.schemas";
import type { CompanyRow } from "../contracts/company.types";
import { buildCompanyColumns } from "./company-columns";

interface CompaniesTableProps {
  result: PaginatedResult<CompanyRow>;
  filters: CompanyListFilters;
  owners: readonly SelectOption[];
  groups: readonly SelectOption[];
  canEdit: boolean;
  canArchive: boolean;
}

function emptyTextKey(
  { archived, search, ownerId, groupId }: CompanyListFilters,
  canEdit: boolean,
) {
  if ([search, ownerId, groupId].some((filter) => filter !== undefined)) {
    return "companies-none-found";
  }
  if (archived) {
    return "companies-archive-empty";
  }
  return canEdit ? "companies-empty" : "companies-empty-view";
}

export function CompaniesTable({
  result,
  filters,
  owners,
  groups,
  canEdit,
  canArchive,
}: CompaniesTableProps) {
  const t = useTranslations("contacts");
  const { archived, search, ownerId, groupId } = filters;
  const { update, setFilter, isPending } = useListUrlParams(
    "/contacts/companies",
  );
  const { sorting, onSortingChange } = useListSorting(filters, update);
  const columns = useMemo(
    () => buildCompanyColumns(t, { archived, canArchive }),
    [t, archived, canArchive],
  );
  const ids = useMemo(() => result.items.map(({ id }) => id), [result.items]);
  const { regionRef, rowMayLeave } = useRowFocus(ids);

  const isUnknownGroup =
    groupId !== undefined && groups.every(({ value }) => value !== groupId);
  const groupOptions = isUnknownGroup
    ? [...groups, { value: groupId, label: t("filter-group-unknown") }]
    : groups;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          label={t("companies-search")}
          value={search}
          update={update}
        />
        {groupOptions.length > 0 && (
          <SearchableSelect
            aria-label={t("filter-group")}
            placeholder={t("filter-group-all")}
            value={groupId ?? null}
            onChange={(next) => setFilter("groupId", next ?? undefined)}
            options={groupOptions}
            className="w-full sm:w-56"
          />
        )}
        <SearchableSelect
          aria-label={t("filter-owner")}
          placeholder={t("filter-owner-all")}
          value={ownerId ?? null}
          onChange={(next) => setFilter("ownerId", next ?? undefined)}
          options={owners}
          className="w-full sm:w-56"
        />
        <ArchivedFilter archived={archived} setFilter={setFilter} />
      </div>
      <ListRegion
        ref={regionRef}
        label={t("companies-title")}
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
                  aria-label={t("companies-title")}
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
