import type { useTranslations } from "next-intl";
import type { ColumnDef, Row } from "@/components/ui/data-table";
import { Link } from "@/i18n/routing";
import { ArchiveButton } from "@/shared/components/archive/archive-button";
import { RestoreButton } from "@/shared/components/archive/restore-button";
import {
  LG_COLUMN,
  stickyActionsColumn,
} from "@/shared/components/list/list-columns";
import type { ProductRow } from "../contracts/catalog.types";
import { archiveProductCommand } from "../services/commands/archive-product-command";
import { restoreProductCommand } from "../services/commands/restore-product-command";

const SHOWN_CODES = 3;

interface ProductColumnsOptions {
  archived: boolean;
  canEdit: boolean;
}

function NameCell({ row }: { row: Row<ProductRow> }) {
  const { id, name } = row.original;
  return (
    <Link
      href={`/catalog/products/${id}`}
      className="line-clamp-2 max-w-80 min-w-32 font-medium whitespace-normal wrap-anywhere underline-offset-4 hover:underline"
    >
      {name}
    </Link>
  );
}

function CodesCell({ row }: { row: Row<ProductRow> }) {
  const { codes } = row.original;
  const shown = codes.slice(0, SHOWN_CODES).join(", ");
  return (
    <span className="whitespace-normal wrap-anywhere">
      {codes.length > SHOWN_CODES
        ? `${shown} +${codes.length - SHOWN_CODES}`
        : shown}
    </span>
  );
}

function ArchiveCell({ row }: { row: Row<ProductRow> }) {
  const { id, name } = row.original;
  return (
    <div className="flex justify-end">
      <ArchiveButton
        action={archiveProductCommand}
        recordId={id}
        recordLabel={name}
      />
    </div>
  );
}

function RestoreCell({ row }: { row: Row<ProductRow> }) {
  const { id, name } = row.original;
  return (
    <div className="flex justify-end">
      <RestoreButton
        action={restoreProductCommand}
        recordId={id}
        recordLabel={name}
      />
    </div>
  );
}

export function buildProductColumns(
  t: ReturnType<typeof useTranslations<"catalog">>,
  { archived, canEdit }: ProductColumnsOptions,
): ColumnDef<ProductRow>[] {
  const columns: ColumnDef<ProductRow>[] = [
    {
      accessorKey: "name",
      header: t("col-name"),
      sortDescFirst: false,
      cell: NameCell,
    },
    {
      accessorKey: "codes",
      header: t("col-code"),
      enableSorting: false,
      cell: CodesCell,
    },
    {
      accessorKey: "unitName",
      header: t("col-unit"),
      enableSorting: false,
      meta: { ...LG_COLUMN },
    },
    {
      accessorKey: "taxRateName",
      header: t("col-tax-rate"),
      enableSorting: false,
      meta: { ...LG_COLUMN },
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
