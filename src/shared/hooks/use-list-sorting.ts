"use client";

import type { SortingState } from "@tanstack/react-table";
import type { UpdateUrlParams } from "@/shared/hooks/use-list-url-params";
import type { ListSort } from "@/shared/lib/list/list-params";

export interface ListSorting {
  sorting: SortingState;
  onSortingChange: (next: SortingState) => void;
}

export function useListSorting(
  { sortBy, sortDir }: ListSort<string>,
  update: UpdateUrlParams,
): ListSorting {
  return {
    sorting: [{ id: sortBy, desc: sortDir === "desc" }],
    onSortingChange: ([first]) =>
      update((params) => {
        if (first) {
          params.set("sortBy", first.id);
          params.set("sortDir", first.desc ? "desc" : "asc");
        } else {
          params.delete("sortBy");
          params.delete("sortDir");
        }
        params.delete("page");
      }),
  };
}
