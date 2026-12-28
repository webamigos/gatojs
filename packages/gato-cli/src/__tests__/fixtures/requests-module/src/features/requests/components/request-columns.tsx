import { useLocale, type useTranslations } from "next-intl";
import type { ColumnDef, Row } from "@/components/ui/data-table";
import { StatusBadge } from "@/features/workflows/components/status-badge";
import { TransitionActions } from "@/features/workflows/components/transition-actions";
import { Link } from "@/i18n/routing";
import { stickyActionsColumn } from "@/shared/components/list/list-columns";
import { OrganizationTime } from "@/shared/components/timezone/organization-time";
import type { RequestRow } from "../contracts/request.types";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import { RequestSummary } from "./request-summary";

function NumberCell({ row }: { row: Row<RequestRow> }) {
  return (
    <Link
      href={`/requests/${row.original.id}`}
      className="font-medium underline-offset-4 hover:underline"
    >
      {row.original.number}
    </Link>
  );
}

function TitleCell({ row }: { row: Row<RequestRow> }) {
  const { title } = row.original;
  return (
    <span
      title={title}
      className="line-clamp-2 max-w-72 min-w-32 whitespace-normal wrap-anywhere"
    >
      {title}
    </span>
  );
}

function StatusCell({ row }: { row: Row<RequestRow> }) {
  const { statusView, approvalNote } = row.original;
  return <StatusBadge view={statusView} note={approvalNote} />;
}

function AmountCell({ row }: { row: Row<RequestRow> }) {
  const locale = useLocale();
  return (
    <span className="tabular-nums">
      {row.original.amount.toLocaleString(locale)}
    </span>
  );
}

function ActionsCell({ row }: { row: Row<RequestRow> }) {
  const { id, number, title, amount, status, transitions } = row.original;
  return (
    <div className="flex justify-end">
      <TransitionActions
        action={transitionRequestCommand}
        recordId={id}
        recordLabel={number}
        status={status}
        transitions={transitions}
        summary={<RequestSummary title={title} amount={amount} />}
      />
    </div>
  );
}

function CreatedCell({ row }: { row: Row<RequestRow> }) {
  return <OrganizationTime date={row.original.createdAt} />;
}

export function buildRequestColumns(
  t: ReturnType<typeof useTranslations<"requests">>,
): ColumnDef<RequestRow>[] {
  return [
    {
      accessorKey: "number",
      header: t("field-number"),
      enableSorting: false,
      cell: NumberCell,
    },
    {
      accessorKey: "status",
      header: t("field-status"),
      enableSorting: false,
      cell: StatusCell,
    },
    {
      accessorKey: "title",
      header: t("field-title"),
      sortDescFirst: false,
      cell: TitleCell,
    },
    {
      accessorKey: "amount",
      header: t("field-amount"),
      enableSorting: false,
      cell: AmountCell,
    },
    {
      accessorKey: "createdAt",
      header: t("field-created"),
      sortDescFirst: true,
      cell: CreatedCell,
    },
    { ...stickyActionsColumn(t("col-actions")), cell: ActionsCell },
  ];
}
