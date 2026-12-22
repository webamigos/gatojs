import type { ColumnDef, Row } from "@/components/ui/data-table";
import { Link } from "@/i18n/routing";
import type { WebhookEndpointRow } from "../contracts/webhook.types";
import { OrganizationTime } from "./organization-time";
import { EndpointStatusBadge } from "./status-badges";
import { endpointStatusLabel } from "./webhook-labels";

const WRAPPED_TEXT = "max-w-72 min-w-32 whitespace-normal wrap-anywhere";

interface CellProps {
  row: Row<WebhookEndpointRow>;
}

function DescriptionCell({ row: { original } }: CellProps) {
  return (
    <Link
      href={`/webhooks/${original.id}`}
      title={original.description}
      className={`${WRAPPED_TEXT} line-clamp-2 rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50`}
    >
      {original.description}
    </Link>
  );
}

function StatusCell({ row }: CellProps) {
  return <EndpointStatusBadge endpoint={row.original} />;
}

function hostOf({ url }: WebhookEndpointRow): string {
  return new URL(url).host;
}

function HostCell({ row }: CellProps) {
  return (
    <span className={`${WRAPPED_TEXT} block text-sm text-muted-foreground`}>
      {hostOf(row.original)}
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
      cell: DescriptionCell,
    },
    {
      id: "status",
      header: t("column-status"),
      accessorFn: (endpoint) => t(endpointStatusLabel(endpoint).labelKey),
      cell: StatusCell,
    },
    {
      id: "host",
      header: t("column-host"),
      accessorFn: hostOf,
      cell: HostCell,
    },
    {
      id: "events",
      header: t("field-events"),
      accessorFn: ({ events }) => events.length,
    },
    {
      accessorKey: "lastSuccessAt",
      header: t("column-last-delivered"),
      cell: ({ row: { original } }) =>
        original.lastSuccessAt ? (
          <OrganizationTime date={original.lastSuccessAt} />
        ) : (
          <span className="text-sm text-muted-foreground">{t("never")}</span>
        ),
    },
  ];
}
