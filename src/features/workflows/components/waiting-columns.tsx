import type { useTranslations } from "next-intl";
import type { ColumnDef, Row } from "@/components/ui/data-table";
import { Link } from "@/i18n/routing";
import { OrganizationTime } from "@/shared/components/timezone/organization-time";
import type { WaitingRow } from "../contracts/waiting.types";
import { StatusBadge } from "./status-badge";

interface CellProps {
  row: Row<WaitingRow>;
}

function RecordCell({ row: { original } }: CellProps) {
  return (
    <Link
      href={original.href}
      title={original.label}
      className="line-clamp-2 max-w-72 min-w-32 rounded-sm font-medium whitespace-normal wrap-anywhere underline decoration-muted-foreground/50 underline-offset-4 outline-none hover:decoration-current focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {original.label}
    </Link>
  );
}

function StatusCell({ row: { original } }: CellProps) {
  return (
    <StatusBadge
      view={original.statusView}
      note={original.approvalNote ?? undefined}
    />
  );
}

function SinceCell({ row: { original } }: CellProps) {
  return <OrganizationTime date={original.since} />;
}

export function buildWaitingColumns(
  t: ReturnType<typeof useTranslations<"workflows">>,
): ColumnDef<WaitingRow>[] {
  return [
    {
      accessorKey: "kind",
      header: t("waiting-kind"),
      enableHiding: false,
    },
    {
      accessorKey: "label",
      header: t("waiting-record"),
      enableHiding: false,
      cell: RecordCell,
    },
    {
      id: "status",
      header: t("waiting-status"),
      enableHiding: false,
      cell: StatusCell,
    },
    {
      accessorKey: "since",
      header: t("waiting-since"),
      enableHiding: false,
      cell: SinceCell,
    },
  ];
}
