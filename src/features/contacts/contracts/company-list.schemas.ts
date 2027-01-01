import { idSchema } from "@/shared/lib/ids";
import { readArchivedFilter } from "@/shared/lib/list/archived-filter";
import {
  readListParams,
  toRecord,
  valueOrUndefined,
  type ListParams,
} from "@/shared/lib/list/list-params";

const COMPANY_SORT_COLUMNS = ["name", "city"] as const;

export interface CompanyListFilters extends ListParams<
  (typeof COMPANY_SORT_COLUMNS)[number]
> {
  archived: boolean;
  ownerId: string | undefined;
  groupId: string | undefined;
}

export function readCompanyListFilters(input: unknown): CompanyListFilters {
  return {
    ...readListParams(input, {
      sortColumns: COMPANY_SORT_COLUMNS,
      defaultSort: { sortBy: "name", sortDir: "asc" },
    }),
    archived: readArchivedFilter(input),
    ownerId: valueOrUndefined(idSchema, toRecord(input).ownerId),
    groupId: valueOrUndefined(idSchema, toRecord(input).groupId),
  };
}
