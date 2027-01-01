import { readArchivedFilter } from "@/shared/lib/list/archived-filter";
import { readListParams, type ListParams } from "@/shared/lib/list/list-params";

const PRODUCT_SORT_COLUMNS = ["name"] as const;

export interface ProductListFilters extends ListParams<
  (typeof PRODUCT_SORT_COLUMNS)[number]
> {
  archived: boolean;
}

export function readProductListFilters(input: unknown): ProductListFilters {
  return {
    ...readListParams(input, {
      sortColumns: PRODUCT_SORT_COLUMNS,
      defaultSort: { sortBy: "name", sortDir: "asc" },
    }),
    archived: readArchivedFilter(input),
  };
}
