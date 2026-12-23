import { formatDateTime } from "@/shared/lib/timezone";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import type { ColumnDef } from "@/components/ui/data-table";
import { Link } from "@/i18n/routing";
import type { ApiKeyRow } from "../contracts/api-key.types";
import type { ApiKeyUsageById } from "../contracts/call-log.types";

export type ApiKeyStatus = "active" | "revoked" | "expired";

export function resolveApiKeyStatus(key: ApiKeyRow, now: Date): ApiKeyStatus {
  if (key.revokedAt) {
    return "revoked";
  }
  if (key.expiresAt && key.expiresAt.getTime() <= now.getTime()) {
    return "expired";
  }
  return "active";
}

const STATUS_VARIANT = {
  active: "success",
  revoked: "destructive",
  expired: "secondary",
} as const;

interface ApiKeyColumnsOptions {
  t: (key: string, values?: Record<string, string>) => string;
  scopeLabel: (scope: string) => string;
  locale: string;
  timeZone: string;
  now: Date;
  usage: ApiKeyUsageById | null;
  pending: boolean;
  onRevoke: (key: ApiKeyRow) => void;
  onDelete: (key: ApiKeyRow) => void;
}

export function buildApiKeyColumns({
  t,
  scopeLabel,
  locale,
  timeZone,
  now,
  usage,
  pending,
  onRevoke,
  onDelete,
}: ApiKeyColumnsOptions): ColumnDef<ApiKeyRow>[] {
  return [
    {
      accessorKey: "name",
      header: t("column-name"),
      meta: { label: t("column-name") },
      cell: ({ row }) => (
        <span className="block w-max max-w-40 font-medium whitespace-normal wrap-anywhere">
          {row.original.name}
        </span>
      ),
    },
    {
      accessorKey: "displayPrefix",
      header: t("column-key"),
      meta: { label: t("column-key") },
      cell: ({ row }) => (
        <span className="font-mono text-xs text-muted-foreground">
          {row.original.displayPrefix}…
        </span>
      ),
    },
    {
      id: "scopes",
      enableSorting: false,
      header: t("column-scopes"),
      meta: { label: t("column-scopes") },
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1">
          {row.original.scopes.map((scope) => (
            <Badge key={scope} variant="outline">
              {scopeLabel(scope)}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      accessorKey: "lastUsedAt",
      header: t("column-last-used"),
      meta: { label: t("column-last-used") },
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-sm text-muted-foreground">
          {row.original.lastUsedAt
            ? formatDateTime(row.original.lastUsedAt, { timeZone, locale })
            : t("never-used")}
        </span>
      ),
    },
    {
      id: "calls",
      header: t("column-calls"),
      meta: { label: t("column-calls") },
      accessorFn: ({ id }) => (usage === null ? null : (usage[id]?.calls ?? 0)),
      cell: ({ row, getValue }) => (
        <div className="flex items-center gap-2">
          <span className="text-sm">
            {getValue<number | null>()?.toLocaleString(locale) ?? "-"}
          </span>
          {usage?.[row.original.id]?.limited && (
            <Badge variant="warning">{t("limited")}</Badge>
          )}
        </div>
      ),
    },
    {
      id: "status",
      header: t("column-status"),
      meta: { label: t("column-status") },
      accessorFn: (key) => resolveApiKeyStatus(key, now),
      cell: ({ row }) => {
        const status = resolveApiKeyStatus(row.original, now);
        return (
          <Badge variant={STATUS_VARIANT[status]}>
            {t(`status-${status}`)}
          </Badge>
        );
      },
    },
    {
      id: "author",
      header: t("column-author"),
      meta: { label: t("column-author") },
      accessorFn: (key) => key.createdBy?.name ?? "",
      cell: ({ row }) => (
        <span className="text-sm">{row.original.createdBy?.name ?? "-"}</span>
      ),
    },
    {
      id: "actions",
      enableSorting: false,
      enableHiding: false,
      header: "",
      cell: ({ row }) => (
        <div className="flex justify-end gap-1">
          <Link
            href={`/api-keys/${row.original.id}`}
            aria-label={t("activity-title", { name: row.original.name })}
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            {t("activity")}
          </Link>
          {!row.original.revokedAt && (
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => onRevoke(row.original)}
            >
              {t("revoke")}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => onDelete(row.original)}
          >
            {t("delete")}
          </Button>
        </div>
      ),
    },
  ];
}
