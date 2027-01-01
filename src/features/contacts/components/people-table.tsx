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
import type { PersonListFilters } from "../contracts/person-list.schemas";
import type { PersonRow } from "../contracts/person.types";
import { buildPersonColumns } from "./person-columns";

interface PeopleTableProps {
  result: PaginatedResult<PersonRow>;
  filters: PersonListFilters;
  canEdit: boolean;
  canArchive: boolean;
}

function emptyTextKey(
  { archived, search }: PersonListFilters,
  canEdit: boolean,
) {
  if (search !== undefined) {
    return "people-none-found";
  }
  if (archived) {
    return "people-archive-empty";
  }
  return canEdit ? "people-empty" : "people-empty-view";
}

export function PeopleTable({
  result,
  filters,
  canEdit,
  canArchive,
}: PeopleTableProps) {
  const t = useTranslations("contacts");
  const { archived, search } = filters;
  const { update, setFilter, isPending } = useListUrlParams("/contacts/people");
  const { sorting, onSortingChange } = useListSorting(filters, update);
  const columns = useMemo(
    () => buildPersonColumns(t, { archived, canArchive }),
    [t, archived, canArchive],
  );
  const ids = useMemo(() => result.items.map(({ id }) => id), [result.items]);
  const { regionRef, rowMayLeave } = useRowFocus(ids);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          label={t("people-search")}
          value={search}
          update={update}
        />
        <ArchivedFilter archived={archived} setFilter={setFilter} />
      </div>
      <ListRegion
        ref={regionRef}
        label={t("people-title")}
        isPending={isPending}
      >
        {result.totalItems === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t(emptyTextKey(filters, canEdit))}
          </p>
        ) : (
          <>
            <Card className="py-0">
              <CardContent className="p-0">
                <RowMayLeaveProvider value={rowMayLeave}>
                  <DataTable
                    aria-label={t("people-title")}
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
            <ListPagination result={result} update={update} />
          </>
        )}
      </ListRegion>
    </div>
  );
}
