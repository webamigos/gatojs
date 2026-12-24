"use client";

import { useCallback, useMemo, useState } from "react";
import { Plus, Users as UsersIcon } from "lucide-react";
import { useTranslations, useLocale } from "next-intl";
import { Button } from "@/components/ui/button";
import { DataTableColumnVisibility } from "@/components/ui/data-table-column-visibility";
import { useColumnVisibility } from "@/components/ui/use-column-visibility";
import { Card, CardContent } from "@/components/ui/card";
import { clientModuleSlots } from "@/modules.client.generated";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import { ListPagination } from "@/shared/components/list/list-pagination";
import { ListRegion } from "@/shared/components/list/list-region";
import { PageHeader } from "@/shared/components/page-header";
import { useListSorting } from "@/shared/hooks/use-list-sorting";
import { useListUrlParams } from "@/shared/hooks/use-list-url-params";
import { RowMayLeaveProvider, useRowFocus } from "@/shared/hooks/use-row-focus";
import type { OrgRole, UserRole } from "@/shared/lib/auth/roles";
import type { PaginatedResult } from "@/shared/types/common";
import { visibleContributions } from "@/shared/lib/modules/slot-access";
import { ImpersonateUserDialog } from "./impersonate-user-dialog";
import { InviteUserDialog } from "./invite-user-dialog";
import type { UserAccountListItem } from "../contracts/user-account.types";
import type { UserListFilters } from "../contracts/user-list.schemas";
import { buildUserAccountColumns } from "./user-account-columns";
import { buildContributedUserColumns } from "./user-table-slot-columns";
import { UsersTable } from "./users-table";
import { UsersToolbar } from "./users-toolbar";

interface UsersManagerProps {
  result: PaginatedResult<UserAccountListItem>;
  filters: UserListFilters;
  currentUserId: string;
  currentUserRole: UserRole;
  adminImpersonation: boolean;
  organizationId: string;
  currentOrgRole: OrgRole | null;
  multiOrg: boolean;
  impersonating: boolean;
  passwordEnabled?: boolean;
  twoFactorEnabled?: boolean;
  roles: string[];
}

export function UsersManager({
  result,
  filters,
  currentUserId,
  currentUserRole,
  adminImpersonation,
  organizationId,
  currentOrgRole,
  multiOrg,
  impersonating,
  passwordEnabled,
  twoFactorEnabled,
  roles,
}: UsersManagerProps) {
  const users = result.items;
  const t = useTranslations("users");
  const translateAny = useTranslations();
  const locale = useLocale();
  const timeZone = useTimezone();
  const [impersonationTarget, setImpersonationTarget] =
    useState<UserAccountListItem | null>(null);
  const [columnVisibility, setColumnVisibility] = useColumnVisibility("users");
  const { update, setFilter, isPending } = useListUrlParams("/users");
  const { sorting, onSortingChange } = useListSorting(filters, update);
  const userIds = useMemo(() => users.map((user) => user.id), [users]);
  const { regionRef, rowMayLeave } = useRowFocus(userIds);
  const hasNoUsers = users.length === 0 && !filters.search && !filters.status;
  const viewer = useMemo(
    () => ({
      userRole: currentUserRole,
      orgRole: currentOrgRole,
      multiOrg,
    }),
    [currentUserRole, currentOrgRole, multiOrg],
  );

  const handleImpersonate = useCallback(
    (userId: string) => {
      setImpersonationTarget(users.find((user) => user.id === userId) ?? null);
    },
    [users],
  );

  const columns = useMemo(() => {
    const contributed = buildContributedUserColumns(
      visibleContributions(clientModuleSlots, "users.table.columns", viewer),
      (key) => translateAny(key),
      organizationId,
    );
    return buildUserAccountColumns(
      t,
      locale,
      {
        userId: currentUserId,
        role: currentUserRole,
        adminImpersonation,
        organizationId,
        orgRole: currentOrgRole,
        multiOrg,
        impersonating,
        passwordEnabled,
        twoFactorEnabled,
        assignableOrganizationRoles: roles,
      },
      null,
      handleImpersonate,
      contributed,
      timeZone,
    );
  }, [
    t,
    translateAny,
    locale,
    timeZone,
    viewer,
    currentUserId,
    currentUserRole,
    currentOrgRole,
    multiOrg,
    impersonating,
    passwordEnabled,
    twoFactorEnabled,
    organizationId,
    adminImpersonation,
    handleImpersonate,
    roles,
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          impersonating ? (
            <Button disabled>
              <Plus aria-hidden="true" />
              {t("invite-user")}
            </Button>
          ) : (
            <InviteUserDialog
              viewer={viewer}
              roles={roles}
              passwordEnabled={passwordEnabled}
            />
          )
        }
      />
      {impersonating && (
        <p className="text-sm text-muted-foreground">{t("blocked-hint")}</p>
      )}
      {hasNoUsers ? (
        <div className="py-12 text-center text-muted-foreground">
          <UsersIcon className="mx-auto mb-2 h-8 w-8" />
          {t("no-users")}
        </div>
      ) : (
        <div className="space-y-4">
          <UsersToolbar filters={filters} update={update} setFilter={setFilter}>
            <DataTableColumnVisibility
              columns={columns}
              visibility={columnVisibility}
              onVisibilityChange={setColumnVisibility}
            />
          </UsersToolbar>
          <ListRegion ref={regionRef} label={t("title")} isPending={isPending}>
            <Card className="py-0">
              <CardContent className="p-0">
                <RowMayLeaveProvider value={rowMayLeave}>
                  <UsersTable
                    aria-label={t("title")}
                    columns={columns}
                    data={users}
                    getRowId={(user) => user.id}
                    sorting={sorting}
                    onSortingChange={onSortingChange}
                    enableMultiSort={false}
                    columnVisibility={columnVisibility}
                    onColumnVisibilityChange={setColumnVisibility}
                  />
                </RowMayLeaveProvider>
              </CardContent>
            </Card>
            {users.length > 0 && (
              <ListPagination result={result} update={update} />
            )}
          </ListRegion>
        </div>
      )}
      {impersonationTarget && (
        <ImpersonateUserDialog
          user={impersonationTarget}
          open
          onOpenChange={(open) => {
            if (!open) {
              setImpersonationTarget(null);
            }
          }}
        />
      )}
    </div>
  );
}
