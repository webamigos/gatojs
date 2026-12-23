import type { ColumnDef, Row } from "@/components/ui/data-table";
import { Link } from "@/i18n/routing";
import { OrganizationTime } from "@/shared/components/timezone/organization-time";
import type { WebhookEndpointRow } from "../contracts/webhook.types";
import { EndpointStatusBadge } from "./status-badges";
import { endpointStatusLabel } from "./webhook-labels";

interface CellProps {
  row: Row<WebhookEndpointRow>;
}

function DescriptionCell({ row: { original } }: CellProps) {
  return (
    <Link
      href={`/webhooks/${original.id}`}
      title={original.description}
      className="line-clamp-2 max-w-72 min-w-32 rounded-sm font-medium whitespace-normal wrap-anywhere underline decoration-muted-foreground/50 underline-offset-4 outline-none hover:decoration-current focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {original.description}
    </Link>
  );
}

function StatusCell({ row }: CellProps) {
  return (
    <div className="max-w-56 min-w-32">
      <EndpointStatusBadge endpoint={row.original} />
    </div>
  );
}

function hostOf({ url }: WebhookEndpointRow): string {
  return new URL(url).host;
}

function HostCell({ row }: CellProps) {
  const host = hostOf(row.original);
  return (
    <span
      title={host}
      className="block max-w-48 truncate text-sm text-muted-foreground"
    >
      {host}
    </span>
  );
}

export function buildEndpointColumns(
  t: (key: string) => string,
): ColumnDef<WebhookEndpointRow>[] {
  return [
    {
      accessorKey: "description",
      header: t("field-description"),
      meta: { label: t("field-description") },
      cell: DescriptionCell,
    },
    {
      id: "status",
      header: t("column-status"),
      meta: { label: t("column-status") },
      accessorFn: (endpoint) => t(endpointStatusLabel(endpoint).labelKey),
      cell: StatusCell,
    },
    {
      id: "host",
      header: t("column-host"),
      meta: { label: t("column-host") },
      accessorFn: hostOf,
      cell: HostCell,
    },
    {
      id: "events",
      header: t("field-events"),
      meta: { label: t("field-events") },
      accessorFn: ({ events }) => events.length,
    },
    {
      accessorKey: "lastSuccessAt",
      header: t("column-last-delivered"),
      meta: { label: t("column-last-delivered") },
      cell: ({ row: { original } }) =>
        original.lastSuccessAt ? (
          <OrganizationTime date={original.lastSuccessAt} />
        ) : (
          <span className="text-sm text-muted-foreground">{t("never")}</span>
        ),
    },
  ];
}
