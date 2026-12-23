import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { ColumnDef, Row } from "@/components/ui/data-table";
import { OrganizationTime } from "@/shared/components/timezone/organization-time";
import type { ApiKeyCallRow } from "../contracts/call-log.types";

const NO_VALUE = "-";

const OUTCOME_VARIANT = {
  ok: "success",
  failed: "secondary",
  denied: "destructive",
  invalid_input: "secondary",
  mutation_denied: "destructive",
  rate_limited: "warning",
  error: "destructive",
} as const;

interface CellProps {
  row: Row<ApiKeyCallRow>;
}

export function callTimeId(callId: string): string {
  return `api-key-call-${callId}`;
}

function TimeCell({ row: { original } }: CellProps) {
  return (
    <span
      id={callTimeId(original.id)}
      tabIndex={-1}
      className="rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <OrganizationTime date={original.createdAt} />
    </span>
  );
}

function OperationCell({ row }: CellProps) {
  return <span className="font-mono text-xs">{row.original.operation}</span>;
}

function OutcomeCell({ row }: CellProps) {
  const t = useTranslations("api-keys");
  const locale = useLocale();
  const { outcome, reason, count } = row.original;
  const label = t(`outcome-${outcome}`);
  return (
    <span className="whitespace-nowrap">
      <Badge variant={OUTCOME_VARIANT[outcome]}>
        {reason === null ? label : `${label} (${t(`reason-${reason}`)})`}
      </Badge>
      {count > 1 && (
        <span className="text-sm text-muted-foreground">
          {` × ${count.toLocaleString(locale)}`}
        </span>
      )}
    </span>
  );
}

function DurationCell({ row }: CellProps) {
  const { durationMs } = row.original;
  return (
    <span className="whitespace-nowrap">
      {durationMs === null ? NO_VALUE : `${durationMs} ms`}
    </span>
  );
}

// WHY: the table renders a cell function as a component, so a function created with the columns
// would remount the cells, and lose the focus, when a refresh brings new calls.
const CELLS = {
  createdAt: TimeCell,
  operation: OperationCell,
  method: ({ row }: CellProps) => row.original.method ?? NO_VALUE,
  outcome: OutcomeCell,
  status: ({ row }: CellProps) => row.original.status ?? NO_VALUE,
  durationMs: DurationCell,
};

const HEADERS = {
  createdAt: "column-time",
  operation: "column-operation",
  method: "column-method",
  outcome: "column-outcome",
  status: "column-http-status",
  durationMs: "column-duration",
} as const;

const COLUMN_ORDER = [
  "createdAt",
  "operation",
  "method",
  "outcome",
  "status",
  "durationMs",
] as const;

export function buildCallColumns(
  t: (key: string) => string,
): ColumnDef<ApiKeyCallRow>[] {
  return COLUMN_ORDER.map((field) => ({
    accessorKey: field,
    header: t(HEADERS[field]),
    meta: { label: t(HEADERS[field]) },
    cell: CELLS[field],
  }));
}
