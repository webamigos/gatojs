"use client";

import { useMemo, type ReactNode, type Ref } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { DataTableColumnVisibility } from "@/components/ui/data-table-column-visibility";
import { useColumnVisibility } from "@/components/ui/use-column-visibility";
import { AccountListToolbar } from "@/shared/components/list/account-list-toolbar";
import { ListPagination } from "@/shared/components/list/list-pagination";
import { ListRegion } from "@/shared/components/list/list-region";
import { useListSorting } from "@/shared/hooks/use-list-sorting";
import { useListUrlParams } from "@/shared/hooks/use-list-url-params";
import type { PaginatedResult } from "@/shared/types/common";
import type { MemberListFilters } from "../contracts/member-list.schemas";
import type { OrganizationMemberListItem } from "../contracts/organization-members.types";
import {
  type MemberRowActions,
  MemberRowActionsContext,
} from "./organization-member-cells";
import { buildOrganizationMemberColumns } from "./organization-member-columns";

interface OrganizationMembersTableProps extends MemberRowActions {
  result: PaginatedResult<OrganizationMemberListItem>;
  filters: MemberListFilters;
  regionRef: Ref<HTMLDivElement>;
  actions?: ReactNode;
}

export function OrganizationMembersTable({
  result,
  filters,
  regionRef,
  actions,
  ...rowActions
}: OrganizationMembersTableProps) {
  const t = useTranslations("organizations");
  const [columnVisibility, setColumnVisibility] =
    useColumnVisibility("members");
  const { update, setFilter, isPending } = useListUrlParams("/users");
  const { sorting, onSortingChange } = useListSorting(filters, update);
  const columns = useMemo(() => buildOrganizationMemberColumns(t), [t]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-medium">{t("members-title")}</h2>
        {actions}
      </div>
      <AccountListToolbar
        searchLabel={t("member-search-label")}
        statusLabels={{
          all: t("member-filter-all"),
          suspended: t("member-filter-suspended"),
        }}
        filters={filters}
        update={update}
        setFilter={setFilter}
      >
        <DataTableColumnVisibility
          columns={columns}
          visibility={columnVisibility}
          onVisibilityChange={setColumnVisibility}
        />
      </AccountListToolbar>
      <ListRegion
        ref={regionRef}
        label={t("members-title")}
        isPending={isPending}
      >
        <Card className="py-0">
          <CardContent className="p-0">
            <MemberRowActionsContext value={rowActions}>
              <DataTable
                aria-label={t("members-title")}
                columns={columns}
                data={result.items}
                getRowId={(member) => member.memberId}
                sorting={sorting}
                onSortingChange={onSortingChange}
                enableMultiSort={false}
                columnVisibility={columnVisibility}
                onColumnVisibilityChange={setColumnVisibility}
              />
            </MemberRowActionsContext>
          </CardContent>
        </Card>
        {result.items.length > 0 && (
          <ListPagination result={result} update={update} />
        )}
      </ListRegion>
    </div>
  );
}
