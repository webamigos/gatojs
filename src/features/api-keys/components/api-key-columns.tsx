import { formatDateTime } from "@/shared/lib/timezone";
import { Badge } from "@/components/ui/badge";
import type { ColumnDef, Row } from "@/components/ui/data-table";
import type { ApiKeyRow } from "../contracts/api-key.types";
import type { ApiKeyUsageById } from "../contracts/call-log.types";
import { ApiKeyRowActions } from "./api-key-row-actions";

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
}

// WHY: the table renders a cell function as a component, so one made anew with the columns would
// mount a new menu button and lose the focus.
function ActionsCell({ row }: { row: Row<ApiKeyRow> }) {
  return (
    <div className="flex justify-end">
      <ApiKeyRowActions apiKey={row.original} />
    </div>
  );
}

export function buildApiKeyColumns({
  t,
  scopeLabel,
  locale,
  timeZone,
  now,
  usage,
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
        <span className="block w-max max-w-36 font-mono text-xs whitespace-normal wrap-anywhere text-muted-foreground">
          {row.original.displayPrefix.slice(0, -6)}
          <span className="whitespace-nowrap">
            {row.original.displayPrefix.slice(-6)}…
          </span>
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
      cell: ActionsCell,
    },
  ];
}
