import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { ColumnDef, Row } from "@/components/ui/data-table";
import { Link } from "@/i18n/routing";
import { ArchiveButton } from "@/shared/components/archive/archive-button";
import { RestoreButton } from "@/shared/components/archive/restore-button";
import {
  LG_COLUMN,
  stickyActionsColumn,
} from "@/shared/components/list/list-columns";
import type { PriceListRow } from "../contracts/price.types";
import { archivePriceListCommand } from "../services/commands/archive-price-list-command";
import { restorePriceListCommand } from "../services/commands/restore-price-list-command";
import { usePeriodText } from "./use-period-text";

interface PriceListColumnsOptions {
  archived: boolean;
  canEdit: boolean;
}

const STATE_COLORS = {
  valid: "success",
  future: "secondary",
  ended: "outline",
} as const;

function NameCell({ row }: { row: Row<PriceListRow> }) {
  const { id, name } = row.original;
  return (
    <Link
      href={`/catalog/price-lists/${id}`}
      className="line-clamp-2 max-w-80 min-w-32 font-medium whitespace-normal wrap-anywhere underline-offset-4 hover:underline"
    >
      {name}
    </Link>
  );
}

function AudienceCell({ row }: { row: Row<PriceListRow> }) {
  const t = useTranslations("catalog");
  const { forEveryone, groupNames } = row.original;
  const audience = [...(forEveryone ? [t("for-everyone")] : []), ...groupNames];
  return (
    <span className="whitespace-normal wrap-anywhere">
      {audience.join(", ") || t("for-nobody")}
    </span>
  );
}

function PeriodCell({ row }: { row: Row<PriceListRow> }) {
  return usePeriodText(useLocale())(row.original);
}

function StateCell({ row }: { row: Row<PriceListRow> }) {
  const t = useTranslations("catalog");
  const { state } = row.original;
  return <Badge variant={STATE_COLORS[state]}>{t(`state-${state}`)}</Badge>;
}

function ArchiveCell({ row }: { row: Row<PriceListRow> }) {
  const t = useTranslations("catalog");
  const { id, name } = row.original;
  return (
    <div className="flex justify-end">
      <ArchiveButton
        action={archivePriceListCommand}
        recordId={id}
        recordLabel={name}
        description={t("price-list-archive-effect")}
      />
    </div>
  );
}

function RestoreCell({ row }: { row: Row<PriceListRow> }) {
  const { id, name } = row.original;
  return (
    <div className="flex justify-end">
      <RestoreButton
        action={restorePriceListCommand}
        recordId={id}
        recordLabel={name}
      />
    </div>
  );
}

export function buildPriceListColumns(
  t: ReturnType<typeof useTranslations<"catalog">>,
  { archived, canEdit }: PriceListColumnsOptions,
): ColumnDef<PriceListRow>[] {
  const columns: ColumnDef<PriceListRow>[] = [
    {
      accessorKey: "name",
      header: t("col-name"),
      sortDescFirst: false,
      cell: NameCell,
    },
    {
      accessorKey: "state",
      header: t("col-state"),
      enableSorting: false,
      cell: StateCell,
    },
    {
      accessorKey: "currency",
      header: t("col-currency"),
      enableSorting: false,
    },
    {
      id: "audience",
      header: t("col-audience"),
      enableSorting: false,
      cell: AudienceCell,
    },
    {
      id: "period",
      header: t("col-period"),
      enableSorting: false,
      meta: { ...LG_COLUMN },
      cell: PeriodCell,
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
