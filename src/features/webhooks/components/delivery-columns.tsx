import type { ColumnDef } from "@/components/ui/data-table";
import { formatDateTime } from "@/shared/lib/timezone";
import type { WebhookDeliveryRow } from "../contracts/webhook.types";
import { DeliveryRowActions } from "./delivery-row-actions";
import { DeliveryStatusBadge } from "./status-badges";
import { NO_VALUE } from "./webhook-labels";

interface DeliveryColumnsOptions {
  t: (key: string) => string;
  locale: string;
  timeZone: string;
}

export function buildDeliveryColumns({
  t,
  locale,
  timeZone,
}: DeliveryColumnsOptions): ColumnDef<WebhookDeliveryRow>[] {
  return [
    {
      accessorKey: "type",
      header: t("column-event"),
      cell: ({ row }) => (
        <span className="font-mono text-xs">{row.original.type}</span>
      ),
    },
    {
      accessorKey: "status",
      header: t("column-status"),
      cell: ({ row }) => <DeliveryStatusBadge status={row.original.status} />,
    },
    {
      accessorKey: "attempts",
      header: t("column-attempts"),
      cell: ({ row }) => row.original.attempts,
    },
    {
      accessorKey: "lastStatusCode",
      header: t("column-status-code"),
      cell: ({ row }) => row.original.lastStatusCode ?? NO_VALUE,
    },
    {
      accessorKey: "createdAt",
      header: t("column-time"),
      cell: ({ row }) => (
        <span className="text-sm whitespace-nowrap text-muted-foreground">
          {formatDateTime(row.original.createdAt, { timeZone, locale })}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      enableHiding: false,
      cell: ({ row }) => <DeliveryRowActions delivery={row.original} />,
    },
  ];
}
