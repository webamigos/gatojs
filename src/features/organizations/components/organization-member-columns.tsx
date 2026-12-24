import type { ComponentType } from "react";
import type { useTranslations } from "next-intl";
import type { ColumnDef, Row } from "@/components/ui/data-table";
import {
  LG_COLUMN,
  stickyActionsColumn,
  XL_COLUMN,
} from "@/shared/components/list/list-columns";
import { PersonEmailCell } from "@/shared/components/list/person-cells";
import type { MemberListSortColumn } from "../contracts/member-list.schemas";
import type { OrganizationMemberListItem } from "../contracts/organization-members.types";
import {
  MemberActionsCell,
  MemberJoinedCell,
  MemberNameCell,
  MemberRoleCell,
  MemberStatusCell,
} from "./organization-member-cells";

type MemberColumn = ColumnDef<OrganizationMemberListItem>;

interface MemberCellContext {
  row: Row<OrganizationMemberListItem>;
}

const COMPACT_NAME_WIDTH = "max-lg:w-full max-lg:max-w-0";

// WHY: the table renders a cell function as a component, so a new function per render
// would remount the cells and drop the focus. These are created once.
const CELLS = {
  name: ({ row }) => <MemberNameCell member={row.original} />,
  email: ({ row }) => <PersonEmailCell email={row.original.email} />,
  role: ({ row }) => <MemberRoleCell member={row.original} />,
  status: ({ row }) => <MemberStatusCell member={row.original} />,
  joinedAt: ({ row }) => <MemberJoinedCell member={row.original} />,
  actions: ({ row }) => <MemberActionsCell member={row.original} />,
} satisfies Record<
  MemberListSortColumn | "actions",
  ComponentType<MemberCellContext>
>;

export function buildOrganizationMemberColumns(
  t: ReturnType<typeof useTranslations<"organizations">>,
): MemberColumn[] {
  const sortable = (
    id: MemberListSortColumn,
    label: string,
    meta?: MemberColumn["meta"],
  ): MemberColumn => ({
    accessorKey: id,
    sortDescFirst: false,
    header: () => <span className="truncate">{label}</span>,
    meta: { label, ...meta },
    cell: CELLS[id],
  });

  return [
    sortable("name", t("member-col-name"), {
      className: COMPACT_NAME_WIDTH,
      cellClassName: COMPACT_NAME_WIDTH,
    }),
    sortable("email", t("member-col-email"), XL_COLUMN),
    sortable("role", t("member-col-role")),
    sortable("status", t("member-col-status"), LG_COLUMN),
    sortable("joinedAt", t("member-col-joined"), LG_COLUMN),
    {
      ...stickyActionsColumn(t("member-col-actions")),
      cell: CELLS.actions,
    },
  ];
}
