import { useLocale, type useTranslations } from "next-intl";
import type { ColumnDef, Row } from "@/components/ui/data-table";
import { StatusBadge } from "@/features/workflows/components/status-badge";
import { TransitionActions } from "@/features/workflows/components/transition-actions";
import { Link } from "@/i18n/routing";
import { RestoreButton } from "@/shared/components/archive/restore-button";
import { stickyActionsColumn } from "@/shared/components/list/list-columns";
import { OrganizationTime } from "@/shared/components/timezone/organization-time";
import type { RequestRow } from "../contracts/request.types";
import { restoreRequestCommand } from "../services/commands/restore-request-command";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import { ArchiveRequestButton } from "./archive-request-button";
import { RequestSummary } from "./request-summary";

interface RequestColumnsOptions {
  archived: boolean;
  canArchive: boolean;
}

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

function ReasonCell({ row }: { row: Row<RequestRow> }) {
  const { archiveReason } = row.original;
  if (archiveReason === null) {
    return "–";
  }
  return (
    <span
      title={archiveReason}
      className="line-clamp-3 max-w-72 min-w-32 whitespace-pre-line wrap-anywhere"
    >
      {archiveReason}
    </span>
  );
}

function RestoreCell({ row }: { row: Row<RequestRow> }) {
  const { id, number } = row.original;
  return (
    <div className="flex justify-end">
      <RestoreButton
        action={restoreRequestCommand}
        recordId={id}
        recordLabel={number}
      />
    </div>
  );
}

function ActiveActionsCell({
  row,
  canArchive,
}: {
  row: Row<RequestRow>;
  canArchive: boolean;
}) {
  const { id, number, title, amount, status, transitions, openItems } =
    row.original;
  return (
    <div className="flex flex-col items-end gap-2 sm:flex-row sm:items-center sm:justify-end">
      <TransitionActions
        action={transitionRequestCommand}
        recordId={id}
        recordLabel={number}
        status={status}
        transitions={transitions}
        summary={<RequestSummary title={title} amount={amount} />}
      />
      {canArchive && (
        <ArchiveRequestButton
          requestId={id}
          number={number}
          openItems={openItems}
        />
      )}
    </div>
  );
}

function CreatedCell({ row }: { row: Row<RequestRow> }) {
  return <OrganizationTime date={row.original.createdAt} />;
}

function actionsColumns(
  label: string,
  { archived, canArchive }: RequestColumnsOptions,
): ColumnDef<RequestRow>[] {
  if (archived) {
    return canArchive
      ? [{ ...stickyActionsColumn(label), cell: RestoreCell }]
      : [];
  }
  return [
    {
      ...stickyActionsColumn(label),
      cell: ({ row }) => (
        <ActiveActionsCell row={row} canArchive={canArchive} />
      ),
    },
  ];
}

export function buildRequestColumns(
  t: ReturnType<typeof useTranslations<"requests">>,
  options: RequestColumnsOptions,
): ColumnDef<RequestRow>[] {
  const reasonColumn: ColumnDef<RequestRow> = {
    accessorKey: "archiveReason",
    header: t("field-archive-reason"),
    enableSorting: false,
    cell: ReasonCell,
  };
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
    ...(options.archived ? [reasonColumn] : []),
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
    ...actionsColumns(t("col-actions"), options),
  ];
}
