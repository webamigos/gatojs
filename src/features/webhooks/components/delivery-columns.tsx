import type { ColumnDef, Row } from "@/components/ui/data-table";
import { OrganizationTime } from "@/shared/components/timezone/organization-time";
import type { WebhookDeliveryRow } from "../contracts/webhook.types";
import {
  DeliveryEventButton,
  DeliveryRowActions,
} from "./delivery-row-actions";
import { DeliveryStatusBadge } from "./status-badges";
import { NO_VALUE } from "./webhook-labels";

interface CellProps {
  row: Row<WebhookDeliveryRow>;
}

// WHY: the table renders a cell function as a component, so a function created with the columns
// would remount the buttons, and lose their focus, when a refresh brings new messages.
const CELLS = {
  type: ({ row }: CellProps) => <DeliveryEventButton delivery={row.original} />,
  status: ({ row }: CellProps) => (
    <DeliveryStatusBadge status={row.original.status} />
  ),
  attempts: ({ row }: CellProps) => row.original.attempts,
  lastStatusCode: ({ row }: CellProps) =>
    row.original.lastStatusCode ?? NO_VALUE,
  createdAt: ({ row }: CellProps) => (
    <OrganizationTime date={row.original.createdAt} />
  ),
  actions: ({ row }: CellProps) => (
    <DeliveryRowActions delivery={row.original} />
  ),
};

export function buildDeliveryColumns(
  t: (key: string) => string,
): ColumnDef<WebhookDeliveryRow>[] {
  return [
    {
      accessorKey: "type",
      header: t("column-event"),
      meta: { label: t("column-event") },
      cell: CELLS.type,
    },
    {
      accessorKey: "status",
      header: t("column-status"),
      meta: { label: t("column-status") },
      cell: CELLS.status,
    },
    {
      accessorKey: "attempts",
      header: t("column-attempts"),
      meta: { label: t("column-attempts") },
      cell: CELLS.attempts,
    },
    {
      accessorKey: "lastStatusCode",
      header: t("column-status-code"),
      meta: { label: t("column-status-code") },
      cell: CELLS.lastStatusCode,
    },
    {
      accessorKey: "createdAt",
      header: t("column-time"),
      meta: { label: t("column-time") },
      cell: CELLS.createdAt,
    },
    { id: "actions", header: "", enableHiding: false, cell: CELLS.actions },
  ];
}
