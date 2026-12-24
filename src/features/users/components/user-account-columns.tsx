import { UserCog } from "lucide-react";
import type { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type ColumnDef } from "@/components/ui/data-table";
import {
  LG_COLUMN,
  stickyActionsColumn,
  XL_COLUMN,
} from "@/shared/components/list/list-columns";
import {
  PersonEmailCell,
  PersonNameCell,
} from "@/shared/components/list/person-cells";
import { DEFAULT_TIMEZONE, formatDateTime } from "@/shared/lib/timezone";
import { ClientSlot } from "@/shared/components/client-slot";
import { canImpersonate } from "@/shared/lib/auth/impersonation-policy";
import {
  USER_ROLES,
  type OrgRole,
  type UserRole,
} from "@/shared/lib/auth/roles";
import type { UserAccountListItem } from "../contracts/user-account.types";
import { UserAccountActions } from "./user-account-actions";
import { UserStatusBadge } from "./user-status-badge";
import { OrganizationRoleCell } from "./organization-role-cell";

const ROLE_BADGES: Record<
  UserRole,
  {
    labelKey: "role-user" | "role-admin" | "role-superadmin";
    variant: "outline" | "info" | "warning";
  }
> = {
  [USER_ROLES.USER]: { labelKey: "role-user", variant: "outline" },
  [USER_ROLES.ADMIN]: { labelKey: "role-admin", variant: "info" },
  [USER_ROLES.SUPERADMIN]: { labelKey: "role-superadmin", variant: "warning" },
};

export interface UserAccountViewer {
  userId: string;
  role: UserRole;
  adminImpersonation: boolean;
  organizationId: string;
  orgRole: OrgRole | null;
  multiOrg: boolean;
  impersonating?: boolean;
  passwordEnabled?: boolean;
  twoFactorEnabled?: boolean;
  assignableOrganizationRoles?: readonly string[];
}

export function buildUserAccountColumns(
  t: ReturnType<typeof useTranslations<"users">>,
  locale: string,
  viewer: UserAccountViewer,
  pendingId: string | null,
  onImpersonate: (userId: string) => void,
  contributedColumns: readonly ColumnDef<UserAccountListItem>[],
  timeZone: string = DEFAULT_TIMEZONE,
): ColumnDef<UserAccountListItem>[] {
  return [
    {
      accessorKey: "name",
      sortDescFirst: false,
      header: t("col-name"),
      meta: { label: t("col-name") },
      cell: ({ row }) => (
        <PersonNameCell name={row.original.name} email={row.original.email} />
      ),
    },
    {
      accessorKey: "email",
      sortDescFirst: false,
      header: t("col-email"),
      meta: { label: t("col-email"), ...XL_COLUMN },
      cell: ({ row }) => <PersonEmailCell email={row.original.email} />,
    },
    {
      accessorKey: "role",
      sortDescFirst: false,
      header: t("col-role"),
      meta: { label: t("col-role") },
      cell: ({ row }) => {
        const badge = ROLE_BADGES[row.original.role];
        return <Badge variant={badge.variant}>{t(badge.labelKey)}</Badge>;
      },
    },
    {
      id: "status",
      sortDescFirst: false,
      accessorFn: (row) => (row.suspended ? 1 : 0),
      header: t("col-status"),
      meta: { label: t("col-status") },
      cell: ({ row }) => (
        <UserStatusBadge row={row.original} timeZone={timeZone} />
      ),
    },
    {
      accessorKey: "createdAt",
      sortDescFirst: true,
      header: t("col-created"),
      meta: { label: t("col-created"), ...LG_COLUMN },
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-sm text-muted-foreground">
          {formatDateTime(new Date(row.original.createdAt), {
            timeZone,
            locale,
            style: "date",
          })}
        </span>
      ),
    },
    {
      id: "organizationRole",
      sortDescFirst: false,
      accessorFn: (row) => row.organizationRole ?? "",
      header: t("role-label"),
      meta: { label: t("role-label") },
      cell: ({ row }) => (
        <OrganizationRoleCell
          userId={row.original.id}
          userName={row.original.name}
          organizationRole={row.original.organizationRole}
          roles={viewer.assignableOrganizationRoles ?? []}
          disabled={viewer.impersonating === true}
        />
      ),
    },
    ...contributedColumns,
    {
      ...stickyActionsColumn(t("col-actions")),
      cell: ({ row }) => {
        const showImpersonate =
          !row.original.suspended &&
          row.original.id !== viewer.userId &&
          canImpersonate({
            actorRole: viewer.role,
            targetRole: row.original.role,
            adminImpersonation: viewer.adminImpersonation,
          });
        return (
          <div className="flex justify-end">
            {showImpersonate && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onImpersonate(row.original.id)}
                disabled={pendingId !== null || viewer.impersonating === true}
                aria-label={t("action-impersonate")}
                title={t("action-impersonate")}
              >
                <UserCog className="h-4 w-4" />
              </Button>
            )}
            <UserAccountActions user={row.original} viewer={viewer} />
            <ClientSlot
              id="users.table.row-actions"
              context={{
                userId: row.original.id,
                organizationId: viewer.organizationId,
              }}
              viewer={{
                userRole: viewer.role,
                orgRole: viewer.orgRole,
                multiOrg: viewer.multiOrg,
              }}
            />
          </div>
        );
      },
    },
  ];
}
