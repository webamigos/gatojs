"use client";

import { useCallback, useMemo, useState } from "react";
import { Plus, Users as UsersIcon } from "lucide-react";
import { useTranslations, useLocale } from "next-intl";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { Card, CardContent } from "@/components/ui/card";
import { clientModuleSlots } from "@/modules.client.generated";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import { PageHeader } from "@/shared/components/page-header";
import type { OrgRole, UserRole } from "@/shared/lib/auth/roles";
import { visibleContributions } from "@/shared/lib/modules/slot-access";
import { ImpersonateUserDialog } from "./impersonate-user-dialog";
import { InviteUserDialog } from "./invite-user-dialog";
import type { UserAccountListItem } from "../contracts/user-account.types";
import { buildUserAccountColumns } from "./user-account-columns";
import { buildContributedUserColumns } from "./user-table-slot-columns";

interface UsersManagerProps {
  users: UserAccountListItem[];
  currentUserId: string;
  currentUserRole: UserRole;
  adminImpersonation: boolean;
  organizationId: string;
  currentOrgRole: OrgRole | null;
  multiOrg: boolean;
  impersonating: boolean;
  passwordEnabled?: boolean;
  roles: string[];
}

export function UsersManager({
  users,
  currentUserId,
  currentUserRole,
  adminImpersonation,
  organizationId,
  currentOrgRole,
  multiOrg,
  impersonating,
  passwordEnabled,
  roles,
}: UsersManagerProps) {
  const t = useTranslations("users");
  const translateAny = useTranslations();
  const locale = useLocale();
  const timeZone = useTimezone();
  const [impersonationTarget, setImpersonationTarget] =
    useState<UserAccountListItem | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "suspended">("all");
  const visibleUsers = useMemo(
    () =>
      statusFilter === "suspended"
        ? users.filter((user) => user.suspended)
        : users,
    [users, statusFilter],
  );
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
              <Plus className="mr-2 h-4 w-4" />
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
      <Card>
        <CardContent className="space-y-4">
          {users.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground">
              <UsersIcon className="mx-auto mb-2 h-8 w-8" />
              {t("no-users")}
            </div>
          ) : (
            <>
              <div className="flex gap-2">
                {(["all", "suspended"] as const).map((status) => (
                  <Button
                    key={status}
                    type="button"
                    size="sm"
                    variant={statusFilter === status ? "secondary" : "outline"}
                    aria-pressed={statusFilter === status}
                    onClick={() => setStatusFilter(status)}
                  >
                    {t(`filter-status-${status}`)}
                  </Button>
                ))}
              </div>
              <DataTable columns={columns} data={visibleUsers} />
            </>
          )}
        </CardContent>
      </Card>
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
