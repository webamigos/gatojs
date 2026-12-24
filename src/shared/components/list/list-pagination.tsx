"use client";

import { DataTablePagination } from "@/components/ui/data-table";
import { TABLE_PAGE_SIZE_OPTIONS } from "@/shared/constants/table-pagination";
import type { UpdateUrlParams } from "@/shared/hooks/use-list-url-params";
import type { PaginatedResult } from "@/shared/types/common";

export interface ListPaginationProps {
  result: PaginatedResult<unknown>;
  update: UpdateUrlParams;
  pageSizeOptions?: readonly number[];
  resultsLabel?: (from: number, to: number, total: number) => string;
  pageSizeLabel?: string;
  previousLabel?: string;
  nextLabel?: string;
}

export function ListPagination({
  result,
  update,
  pageSizeOptions = TABLE_PAGE_SIZE_OPTIONS,
  ...labels
}: ListPaginationProps) {
  return (
    <DataTablePagination
      page={result.currentPage}
      pageSize={result.pageSize}
      total={result.totalItems}
      pageSizeOptions={[...pageSizeOptions]}
      onPageChange={(page) =>
        update((params) => params.set("page", String(page)))
      }
      onPageSizeChange={(size) =>
        update((params) => {
          params.set("pageSize", String(size));
          params.delete("page");
        })
      }
      {...labels}
    />
  );
}
