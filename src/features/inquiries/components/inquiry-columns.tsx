import { useLocale, useTranslations } from "next-intl";
import type { ColumnDef, Row } from "@/components/ui/data-table";
import { Link } from "@/i18n/routing";
import { LG_COLUMN } from "@/shared/components/list/list-columns";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import { formatDateTime } from "@/shared/lib/timezone";
import type { InquiryRow } from "../contracts/inquiry.types";
import { StatusBadge } from "./status-badge";

function SenderCell({ row }: { row: Row<InquiryRow> }) {
  const t = useTranslations("inquiries");
  const { id, sender } = row.original;
  return (
    <Link
      href={`/inquiries/${id}`}
      className="line-clamp-2 max-w-72 min-w-32 font-medium whitespace-normal wrap-anywhere underline-offset-4 hover:underline"
    >
      {sender ?? t("sender-erased")}
    </Link>
  );
}

function ReceivedCell({ row }: { row: Row<InquiryRow> }) {
  const locale = useLocale();
  const timeZone = useTimezone();
  return (
    <span className="whitespace-nowrap">
      {formatDateTime(row.original.createdAt, { timeZone, locale })}
    </span>
  );
}

function TextCell({ text }: { text: string }) {
  return (
    <span className="line-clamp-2 max-w-60 min-w-24 whitespace-normal wrap-anywhere">
      {text}
    </span>
  );
}

export function buildInquiryColumns(
  t: ReturnType<typeof useTranslations<"inquiries">>,
): ColumnDef<InquiryRow>[] {
  return [
    {
      accessorKey: "sender",
      header: t("col-sender"),
      enableSorting: false,
      cell: SenderCell,
    },
    {
      accessorKey: "company",
      header: t("col-company"),
      enableSorting: false,
      meta: { ...LG_COLUMN },
      cell: ({ row }) => (
        <TextCell text={row.original.company ?? t("not-given")} />
      ),
    },
    {
      accessorKey: "status",
      header: t("col-status"),
      enableSorting: false,
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: "ownerName",
      header: t("col-owner"),
      enableSorting: false,
      meta: { ...LG_COLUMN },
      cell: ({ row }) => row.original.ownerName ?? t("owner-nobody"),
    },
    {
      accessorKey: "formTitle",
      header: t("col-form"),
      enableSorting: false,
      meta: { ...LG_COLUMN },
      cell: ({ row }) => <TextCell text={row.original.formTitle} />,
    },
    {
      accessorKey: "createdAt",
      header: t("col-created-at"),
      sortDescFirst: false,
      cell: ReceivedCell,
    },
  ];
}
