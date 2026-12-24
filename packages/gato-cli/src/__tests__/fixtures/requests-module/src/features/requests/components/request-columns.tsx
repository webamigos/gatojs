import type { useTranslations } from "next-intl";
import type { ColumnDef, Row } from "@/components/ui/data-table";
import { OrganizationTime } from "@/shared/components/timezone/organization-time";
import type { RequestRow } from "../contracts/request.types";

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
    },
    { accessorKey: "title", header: t("field-title"), sortDescFirst: false },
    {
      accessorKey: "createdAt",
      header: t("field-created"),
      sortDescFirst: true,
      cell: CreatedCell,
    },
  ];
}
