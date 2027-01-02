import { useLocale, useTranslations } from "next-intl";
import type { ColumnDef, Row } from "@/components/ui/data-table";
import { Link } from "@/i18n/routing";
import { ArchiveButton } from "@/shared/components/archive/archive-button";
import { RestoreButton } from "@/shared/components/archive/restore-button";
import {
  LG_COLUMN,
  stickyActionsColumn,
} from "@/shared/components/list/list-columns";
import { formatMoney } from "@/shared/lib/numbers";
import { formatCalendarDay } from "@/shared/lib/timezone";
import { isOpen } from "../contracts/quote-status";
import type { QuoteRow } from "../contracts/quote.types";
import { archiveQuoteCommand } from "../services/commands/archive-quote-command";
import { restoreQuoteCommand } from "../services/commands/restore-quote-command";
import { StatusBadge } from "./status-badge";

interface QuoteColumnsOptions {
  archived: boolean;
  canEdit: boolean;
}

function NumberCell({ row }: { row: Row<QuoteRow> }) {
  const { id, number } = row.original;
  return (
    <Link
      href={`/quotes/${id}`}
      className="font-medium whitespace-nowrap underline-offset-4 hover:underline"
    >
      {number}
    </Link>
  );
}

function CustomerCell({ row }: { row: Row<QuoteRow> }) {
  const t = useTranslations("quotes");
  const { customer } = row.original;
  return (
    <span className="line-clamp-2 max-w-72 min-w-32 whitespace-normal wrap-anywhere">
      {customer?.name ?? t(customer ? "customer-erased" : "no-customer")}
    </span>
  );
}

function GrossCell({ row }: { row: Row<QuoteRow> }) {
  const { gross, currency } = row.original;
  return formatMoney(gross, currency, useLocale());
}

function DayCell({ row }: { row: Row<QuoteRow> }) {
  return formatCalendarDay(row.original.validUntil, useLocale());
}

function ArchiveCell({ row }: { row: Row<QuoteRow> }) {
  const { id, number, status } = row.original;
  return (
    <div className="flex justify-end">
      {!isOpen(status) && (
        <ArchiveButton
          action={archiveQuoteCommand}
          recordId={id}
          recordLabel={number}
        />
      )}
    </div>
  );
}

function RestoreCell({ row }: { row: Row<QuoteRow> }) {
  const { id, number } = row.original;
  return (
    <div className="flex justify-end">
      <RestoreButton
        action={restoreQuoteCommand}
        recordId={id}
        recordLabel={number}
      />
    </div>
  );
}

export function buildQuoteColumns(
  t: ReturnType<typeof useTranslations<"quotes">>,
  { archived, canEdit }: QuoteColumnsOptions,
): ColumnDef<QuoteRow>[] {
  const columns: ColumnDef<QuoteRow>[] = [
    {
      accessorKey: "number",
      header: t("col-number"),
      enableSorting: false,
      cell: NumberCell,
    },
    {
      accessorKey: "customer",
      header: t("col-customer"),
      enableSorting: false,
      cell: CustomerCell,
    },
    {
      accessorKey: "status",
      header: t("col-status"),
      enableSorting: false,
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: "gross",
      header: t("col-gross"),
      enableSorting: false,
      meta: {
        cellClassName: "text-right tabular-nums",
        className: "text-right",
      },
      cell: GrossCell,
    },
    {
      accessorKey: "validUntil",
      header: t("col-valid-until"),
      sortDescFirst: false,
      meta: { ...LG_COLUMN },
      cell: DayCell,
    },
    {
      accessorKey: "ownerName",
      header: t("col-owner"),
      enableSorting: false,
      meta: { ...LG_COLUMN },
      cell: ({ row }) => row.original.ownerName ?? t("not-given"),
    },
  ];
  return canEdit
    ? [
        ...columns,
        {
          ...stickyActionsColumn(t("col-actions")),
          cell: archived ? RestoreCell : ArchiveCell,
        },
      ]
    : columns;
}
