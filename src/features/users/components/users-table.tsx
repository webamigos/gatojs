"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import {
  DataTable,
  type ColumnDef,
  type Row,
} from "@/components/ui/data-table";
import type { UserAccountListItem } from "../contracts/user-account.types";

type UserColumn = ColumnDef<UserAccountListItem>;
type DataTableProps = Parameters<typeof DataTable<UserAccountListItem>>[0];

interface UserCellContext {
  row: Row<UserAccountListItem>;
  column: { id: string };
}

type RenderUserCell = (context: UserCellContext) => ReactNode;

const UserCellsContext = createContext<ReadonlyMap<string, RenderUserCell>>(
  new Map(),
);

function columnIdOf(column: UserColumn): string {
  return column.id ?? String("accessorKey" in column && column.accessorKey);
}

// WHY: the table renders a cell function as a component, so a new function after a refresh
// would remount the cells and drop the focus. This one is created once for every column.
function UserCell(context: UserCellContext) {
  return useContext(UserCellsContext).get(context.column.id)?.(context);
}

export function UsersTable({ columns, ...props }: DataTableProps) {
  const cells = useMemo(
    () =>
      new Map(
        columns.map((column) => [
          columnIdOf(column),
          column.cell as RenderUserCell,
        ]),
      ),
    [columns],
  );
  const stableColumns = useMemo(
    () => columns.map((column) => ({ ...column, cell: UserCell })),
    [columns],
  );

  return (
    <UserCellsContext value={cells}>
      <DataTable columns={stableColumns} {...props} />
    </UserCellsContext>
  );
}
