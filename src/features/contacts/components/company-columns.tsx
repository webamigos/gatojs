import type { useTranslations } from "next-intl";
import type { ColumnDef, Row } from "@/components/ui/data-table";
import { Link } from "@/i18n/routing";
import { ArchiveButton } from "@/shared/components/archive/archive-button";
import { RestoreButton } from "@/shared/components/archive/restore-button";
import {
  LG_COLUMN,
  stickyActionsColumn,
} from "@/shared/components/list/list-columns";
import type { CompanyRow } from "../contracts/company.types";
import { archiveCompanyCommand } from "../services/commands/archive-company-command";
import { restoreCompanyCommand } from "../services/commands/restore-company-command";

interface CompanyColumnsOptions {
  archived: boolean;
  canArchive: boolean;
}

function NameCell({ row }: { row: Row<CompanyRow> }) {
  const { id, name } = row.original;
  return (
    <Link
      href={`/contacts/companies/${id}`}
      className="line-clamp-2 max-w-80 min-w-32 font-medium whitespace-normal wrap-anywhere underline-offset-4 hover:underline"
    >
      {name}
    </Link>
  );
}

function ArchiveCell({ row }: { row: Row<CompanyRow> }) {
  const { id, name } = row.original;
  return (
    <div className="flex justify-end">
      <ArchiveButton
        action={archiveCompanyCommand}
        recordId={id}
        recordLabel={name}
      />
    </div>
  );
}

function RestoreCell({ row }: { row: Row<CompanyRow> }) {
  const { id, name } = row.original;
  return (
    <div className="flex justify-end">
      <RestoreButton
        action={restoreCompanyCommand}
        recordId={id}
        recordLabel={name}
      />
    </div>
  );
}

export function buildCompanyColumns(
  t: ReturnType<typeof useTranslations<"contacts">>,
  { archived, canArchive }: CompanyColumnsOptions,
): ColumnDef<CompanyRow>[] {
  const columns: ColumnDef<CompanyRow>[] = [
    {
      accessorKey: "name",
      header: t("col-name"),
      sortDescFirst: false,
      cell: NameCell,
    },
    {
      accessorKey: "identifierValue",
      header: t("col-identifier"),
      enableSorting: false,
      cell: ({ row }) => row.original.identifierValue ?? t("not-given"),
    },
    {
      accessorKey: "city",
      header: t("col-city"),
      sortDescFirst: false,
      cell: ({ row }) => row.original.city ?? t("not-given"),
    },
    {
      accessorKey: "groupName",
      header: t("col-group"),
      enableSorting: false,
      meta: { ...LG_COLUMN },
      cell: ({ row }) => row.original.groupName ?? t("not-given"),
    },
    {
      accessorKey: "ownerName",
      header: t("col-owner"),
      enableSorting: false,
      meta: { ...LG_COLUMN },
      cell: ({ row }) => row.original.ownerName ?? t("not-given"),
    },
  ];
  return canArchive
    ? [
        ...columns,
        {
          ...stickyActionsColumn(t("col-actions")),
          cell: archived ? RestoreCell : ArchiveCell,
        },
      ]
    : columns;
}
