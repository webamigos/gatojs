import { useTranslations } from "next-intl";
import type { ColumnDef, Row } from "@/components/ui/data-table";
import { Link } from "@/i18n/routing";
import { ArchiveButton } from "@/shared/components/archive/archive-button";
import { RestoreButton } from "@/shared/components/archive/restore-button";
import {
  LG_COLUMN,
  stickyActionsColumn,
} from "@/shared/components/list/list-columns";
import type { PersonRow } from "../contracts/person.types";
import { archivePersonCommand } from "../services/commands/archive-person-command";
import { restorePersonCommand } from "../services/commands/restore-person-command";

interface PersonColumnsOptions {
  archived: boolean;
  canArchive: boolean;
}

function NameCell({ row }: { row: Row<PersonRow> }) {
  const t = useTranslations("contacts");
  const { id, name } = row.original;
  return (
    <Link
      href={`/contacts/people/${id}`}
      className="line-clamp-2 max-w-80 min-w-32 font-medium whitespace-normal wrap-anywhere underline-offset-4 hover:underline"
    >
      {name ?? t("person-removed")}
    </Link>
  );
}

function CompaniesCell({ row }: { row: Row<PersonRow> }) {
  const t = useTranslations("contacts");
  const { companies } = row.original;
  if (companies.length === 0) {
    return t("not-given");
  }
  return (
    <ul className="max-w-80 whitespace-normal">
      {companies.map(({ id, name }) => (
        <li key={id}>
          <Link
            href={`/contacts/companies/${id}`}
            className="wrap-anywhere underline-offset-4 hover:underline"
          >
            {name}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ArchiveCell({ row }: { row: Row<PersonRow> }) {
  const { id, name } = row.original;
  return (
    <div className="flex justify-end">
      <ArchiveButton
        action={archivePersonCommand}
        recordId={id}
        recordLabel={name ?? ""}
      />
    </div>
  );
}

function RestoreCell({ row }: { row: Row<PersonRow> }) {
  const { id, name } = row.original;
  return (
    name !== null && (
      <div className="flex justify-end">
        <RestoreButton
          action={restorePersonCommand}
          recordId={id}
          recordLabel={name}
        />
      </div>
    )
  );
}

export function buildPersonColumns(
  t: ReturnType<typeof useTranslations<"contacts">>,
  { archived, canArchive }: PersonColumnsOptions,
): ColumnDef<PersonRow>[] {
  const columns: ColumnDef<PersonRow>[] = [
    {
      accessorKey: "name",
      header: t("col-person"),
      sortDescFirst: false,
      cell: NameCell,
    },
    {
      accessorKey: "email",
      header: t("field-email"),
      enableSorting: false,
      cell: ({ row }) => row.original.email ?? t("not-given"),
    },
    {
      accessorKey: "phone",
      header: t("field-phone"),
      enableSorting: false,
      cell: ({ row }) => row.original.phone ?? t("not-given"),
    },
    {
      accessorKey: "companies",
      header: t("companies-title"),
      enableSorting: false,
      meta: { ...LG_COLUMN },
      cell: CompaniesCell,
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
