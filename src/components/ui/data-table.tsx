"use client";

import type {
  ColumnDef,
  Row,
  ExpandedState,
  SortingState,
  Updater,
  VisibilityState,
} from "@tanstack/react-table";

declare module "@tanstack/react-table" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData, TValue> {
    className?: string;
    cellClassName?: string;
    label?: string;
  }
}

import {
  flexRender,
  getCoreRowModel,
  getExpandedRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { Fragment, useState } from "react";
import { useTranslations } from "next-intl";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsUpDown,
} from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useColumnVisibility } from "@/components/ui/use-column-visibility";
import { usePaginationFocus } from "@/components/ui/use-pagination-focus";
import {
  DataTableColumnVisibility,
  getHideableColumnDefs,
} from "@/components/ui/data-table-column-visibility";
import { TABLE_PAGE_SIZE_OPTIONS } from "@/shared/constants/table-pagination";

export type { ColumnDef, Row };

export interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  pageSizeOptions?: number[];
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

interface DataTablePaginationProps extends PaginationProps {
  resultsLabel?: (from: number, to: number, total: number) => string;
  pageSizeLabel?: string;
  previousLabel?: string;
  nextLabel?: string;
}

export function DataTablePagination({
  page,
  pageSize,
  total,
  pageSizeOptions,
  onPageChange,
  onPageSizeChange,
  resultsLabel,
  pageSizeLabel,
  previousLabel,
  nextLabel,
}: DataTablePaginationProps) {
  const t = useTranslations("common.table");
  const { previousRef, nextRef } = usePaginationFocus(page);
  const formatResults =
    resultsLabel ?? ((from, to, tot) => t("range", { from, to, total: tot }));
  const pageSizeText = pageSizeLabel ?? t("rows-per-page");
  const previousText = previousLabel ?? t("previous");
  const nextText = nextLabel ?? t("next");
  const sizes: readonly number[] = pageSizeOptions ?? TABLE_PAGE_SIZE_OPTIONS;
  const hasSizeChoice = sizes.length !== 1 || sizes[0] !== pageSize;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="text-sm text-muted-foreground">
        {formatResults(
          Math.min((page - 1) * pageSize + 1, total),
          Math.min(page * pageSize, total),
          total,
        )}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        {hasSizeChoice && (
          <>
            <span className="hidden text-sm text-muted-foreground sm:inline">
              {pageSizeText}
            </span>
            <Select
              value={String(pageSize)}
              onValueChange={(v) => onPageSizeChange(Number(v))}
            >
              <SelectTrigger size="sm" aria-label={pageSizeText}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {sizes.map((s) => (
                  <SelectItem key={s} value={String(s)}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        )}
        <Button
          ref={previousRef}
          variant="outline"
          size="sm"
          aria-label={previousText}
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">{previousText}</span>
        </Button>
        <Button
          ref={nextRef}
          variant="outline"
          size="sm"
          aria-label={nextText}
          disabled={page >= Math.ceil(total / pageSize)}
          onClick={() => onPageChange(page + 1)}
        >
          <span className="hidden sm:inline">{nextText}</span>
          <ChevronRight className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

interface DataTableProps<TData> {
  "aria-label"?: string;
  columns: ColumnDef<TData>[];
  data: TData[];
  getRowId?: (row: TData) => string;
  pagination?: PaginationProps;
  enableSorting?: boolean;
  enableMultiSort?: boolean;
  emptyMessage?: string;
  resultsLabel?: (from: number, to: number, total: number) => string;
  pageSizeLabel?: string;
  previousLabel?: string;
  nextLabel?: string;
  renderSubRow?: (row: Row<TData>) => React.ReactNode;
  /**
   * Makes each row activate on click / Enter / Space. Clicks coming from
   * controls inside a cell (edit, delete, …) must be stopped there — see
   * `EanMappingActions` — or they reach this handler too.
   */
  onRowClick?: (row: Row<TData>) => void;
  sorting?: SortingState;
  onSortingChange?: (sorting: SortingState) => void;
  storageKey?: string;
  columnVisibility?: VisibilityState;
  onColumnVisibilityChange?: (updater: Updater<VisibilityState>) => void;
}

function resolveRowActivation<TData>(
  row: Row<TData>,
  isExpandable: boolean,
  onRowClick?: (row: Row<TData>) => void,
): (() => void) | undefined {
  if (isExpandable) {
    return row.getToggleExpandedHandler();
  }
  if (onRowClick) {
    return () => onRowClick(row);
  }
  return undefined;
}

export function DataTable<TData>({
  "aria-label": ariaLabel,
  columns,
  data,
  getRowId,
  pagination,
  enableSorting = true,
  enableMultiSort = true,
  emptyMessage,
  resultsLabel,
  pageSizeLabel,
  previousLabel,
  nextLabel,
  renderSubRow,
  onRowClick,
  sorting,
  onSortingChange,
  storageKey,
  columnVisibility: controlledColumnVisibility,
  onColumnVisibilityChange: controlledOnColumnVisibilityChange,
}: DataTableProps<TData>) {
  const tCommon = useTranslations("common");
  const [localSorting, setLocalSorting] = useState<SortingState>([]);
  const [expanded, setExpanded] = useState<ExpandedState>({});
  const [localColumnVisibility, setLocalColumnVisibility] =
    useColumnVisibility(storageKey);

  const isServerPaginated = !!pagination;
  const isControlledSort =
    sorting !== undefined && onSortingChange !== undefined;
  const isControlledVisibility =
    controlledColumnVisibility !== undefined &&
    controlledOnColumnVisibilityChange !== undefined;
  const columnVisibility = isControlledVisibility
    ? controlledColumnVisibility
    : localColumnVisibility;
  const onColumnVisibilityChange = isControlledVisibility
    ? controlledOnColumnVisibilityChange
    : setLocalColumnVisibility;

  const getSortConfig = () => {
    if (isControlledSort) {
      return {
        manualSorting: true,
        onSortingChange: (updater: Updater<SortingState>) => {
          const next =
            typeof updater === "function" ? updater(sorting!) : updater;
          onSortingChange(next);
        },
      };
    }
    if (isServerPaginated) {
      return { manualSorting: true };
    }
    return {
      getSortedRowModel: getSortedRowModel(),
      onSortingChange: setLocalSorting,
    };
  };

  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    columns,
    getRowId,
    getCoreRowModel: getCoreRowModel(),
    enableSorting,
    isMultiSortEvent: enableMultiSort ? undefined : () => false,
    ...getSortConfig(),
    ...(renderSubRow && {
      getExpandedRowModel: getExpandedRowModel(),
      onExpandedChange: setExpanded,
      getRowCanExpand: () => true,
    }),
    manualPagination: isServerPaginated,
    pageCount: pagination
      ? Math.max(1, Math.ceil(pagination.total / pagination.pageSize))
      : undefined,
    onColumnVisibilityChange,
    state: {
      sorting: isControlledSort ? sorting : localSorting,
      expanded,
      columnVisibility,
    },
  });

  const rows = table.getRowModel().rows;
  const hasColumnsButton =
    !isControlledVisibility && getHideableColumnDefs(columns).length >= 2;
  const lastColumnId = table.getVisibleLeafColumns().at(-1)?.id;

  return (
    <div className="space-y-3">
      <div className="relative">
        {hasColumnsButton && (
          <div className="absolute top-0 right-0 z-20 flex h-10 items-center bg-muted px-1">
            <DataTableColumnVisibility
              columns={columns}
              visibility={columnVisibility}
              onVisibilityChange={onColumnVisibilityChange}
              iconOnly
            />
          </div>
        )}
        <div
          className={cn("overflow-x-auto", rows.length === 0 && "@container")}
        >
          <Table aria-label={ariaLabel}>
            <TableHeader>
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map((header) => {
                    const canSort = enableSorting && header.column.getCanSort();
                    const sorted = header.column.getIsSorted();
                    return (
                      <TableHead
                        key={header.id}
                        className={cn(
                          header.column.columnDef.meta?.className,
                          hasColumnsButton &&
                            header.column.id === lastColumnId &&
                            "pr-10",
                        )}
                        aria-sort={
                          // eslint-disable-next-line no-nested-ternary
                          sorted === "asc"
                            ? "ascending"
                            : sorted === "desc"
                              ? "descending"
                              : undefined
                        }
                      >
                        {/* eslint-disable-next-line no-nested-ternary */}
                        {header.isPlaceholder ? null : canSort ? (
                          <button
                            type="button"
                            className={cn(
                              "inline-flex w-full items-center gap-1 select-none hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded",
                              (
                                header.column.columnDef.meta as
                                  { className?: string } | undefined
                              )?.className?.includes("text-right") &&
                                "justify-end",
                            )}
                            onClick={header.column.getToggleSortingHandler()}
                          >
                            {flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )}
                            <span
                              className={cn(
                                "text-muted-foreground",
                                (
                                  header.column.columnDef.meta as
                                    { className?: string } | undefined
                                )?.className?.includes("text-right") &&
                                  "order-first",
                              )}
                            >
                              {sorted === "asc" && (
                                <ChevronUp className="h-3 w-3" />
                              )}
                              {sorted === "desc" && (
                                <ChevronDown className="h-3 w-3" />
                              )}
                              {!sorted && (
                                <ChevronsUpDown className="h-3 w-3" />
                              )}
                            </span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            {flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )}
                          </span>
                        )}
                      </TableHead>
                    );
                  })}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={table.getVisibleLeafColumns().length}
                    className="p-0"
                  >
                    <div className="sticky left-0 flex min-h-24 w-[100cqw] items-center justify-center p-2 text-center whitespace-normal text-muted-foreground">
                      {emptyMessage ?? tCommon("no-results")}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => {
                  const subRow = renderSubRow ? renderSubRow(row) : null;
                  const isExpandable = subRow !== null && row.getCanExpand();
                  // Expanding stays the row's action where a sub-row exists.
                  const activateRow = resolveRowActivation(
                    row,
                    isExpandable,
                    onRowClick,
                  );
                  return (
                    <Fragment key={row.id}>
                      <TableRow
                        className={activateRow ? "cursor-pointer" : undefined}
                        tabIndex={activateRow ? 0 : undefined}
                        aria-expanded={
                          isExpandable ? row.getIsExpanded() : undefined
                        }
                        onClick={activateRow}
                        onKeyDown={
                          activateRow
                            ? (e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  activateRow();
                                }
                              }
                            : undefined
                        }
                      >
                        {row.getVisibleCells().map((cell) => (
                          <TableCell
                            key={cell.id}
                            className={
                              cell.column.columnDef.meta?.cellClassName
                            }
                          >
                            {flexRender(
                              cell.column.columnDef.cell,
                              cell.getContext(),
                            )}
                          </TableCell>
                        ))}
                      </TableRow>
                      {isExpandable && row.getIsExpanded() && (
                        <TableRow className="bg-muted/30 hover:bg-muted/30">
                          <TableCell colSpan={columns.length} className="p-0">
                            {subRow}
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {pagination && (
        <div className="pt-1">
          <DataTablePagination
            {...pagination}
            resultsLabel={resultsLabel}
            pageSizeLabel={pageSizeLabel}
            previousLabel={previousLabel}
            nextLabel={nextLabel}
          />
        </div>
      )}
    </div>
  );
}
