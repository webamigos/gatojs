import type { ColumnDef } from "@/components/ui/data-table";
import { Link } from "@/i18n/routing";
import { formatDateTime } from "@/shared/lib/timezone";
import type { WebhookEndpointRow } from "../contracts/webhook.types";
import { EndpointStatusBadge } from "./status-badges";
import { endpointStatusLabel } from "./webhook-labels";

const WRAPPED_TEXT = "block max-w-72 min-w-32 whitespace-normal wrap-anywhere";

interface EndpointColumnsOptions {
  t: (key: string) => string;
  locale: string;
  timeZone: string;
}

export function buildEndpointColumns({
  t,
  locale,
  timeZone,
}: EndpointColumnsOptions): ColumnDef<WebhookEndpointRow>[] {
  return [
    {
      accessorKey: "description",
      header: t("field-description"),
      cell: ({ row }) => (
        <Link
          href={`/webhooks/${row.original.id}`}
          className={`${WRAPPED_TEXT} rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50`}
        >
          {row.original.description}
        </Link>
      ),
    },
    {
      id: "host",
      header: t("column-host"),
      accessorFn: ({ url }) => new URL(url).host,
      cell: ({ getValue }) => (
        <span className={`${WRAPPED_TEXT} text-sm text-muted-foreground`}>
          {getValue<string>()}
        </span>
      ),
    },
    {
      id: "events",
      header: t("field-events"),
      accessorFn: ({ events }) => events.length,
    },
    {
      id: "status",
      header: t("column-status"),
      accessorFn: (endpoint) => t(endpointStatusLabel(endpoint).labelKey),
      cell: ({ row }) => <EndpointStatusBadge endpoint={row.original} />,
    },
    {
      accessorKey: "lastSuccessAt",
      header: t("column-last-delivered"),
      cell: ({ row }) => (
        <span className="text-sm whitespace-nowrap text-muted-foreground">
          {row.original.lastSuccessAt
            ? formatDateTime(row.original.lastSuccessAt, { timeZone, locale })
            : t("never")}
        </span>
      ),
    },
  ];
}
