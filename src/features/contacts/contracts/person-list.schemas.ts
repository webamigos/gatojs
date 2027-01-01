import { readArchivedFilter } from "@/shared/lib/list/archived-filter";
import { readListParams, type ListParams } from "@/shared/lib/list/list-params";

const PERSON_SORT_COLUMNS = ["name"] as const;

export interface PersonListFilters extends ListParams<
  (typeof PERSON_SORT_COLUMNS)[number]
> {
  archived: boolean;
}

export function readPersonListFilters(input: unknown): PersonListFilters {
  return {
    ...readListParams(input, {
      sortColumns: PERSON_SORT_COLUMNS,
      defaultSort: { sortBy: "name", sortDir: "asc" },
    }),
    archived: readArchivedFilter(input),
  };
}
