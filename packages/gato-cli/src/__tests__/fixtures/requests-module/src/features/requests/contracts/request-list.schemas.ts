import { readListParams, type ListParams } from "@/shared/lib/list/list-params";

const REQUEST_LIST_SORT_COLUMNS = ["title", "createdAt"] as const;

export type RequestListFilters = ListParams<
  (typeof REQUEST_LIST_SORT_COLUMNS)[number]
>;

export function readRequestListFilters(input: unknown): RequestListFilters {
  return readListParams(input, {
    sortColumns: REQUEST_LIST_SORT_COLUMNS,
    defaultSort: { sortBy: "createdAt", sortDir: "desc" },
  });
}
