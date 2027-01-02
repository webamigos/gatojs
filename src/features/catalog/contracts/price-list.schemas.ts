import { z } from "zod";
import { readArchivedFilter } from "@/shared/lib/list/archived-filter";
import {
  readListParams,
  toRecord,
  valueOrUndefined,
  type ListParams,
} from "@/shared/lib/list/list-params";

const PRICE_LIST_SORT_COLUMNS = ["name"] as const;
const PRICE_SORT_COLUMNS = ["name"] as const;
const BY_NAME = { sortBy: "name", sortDir: "asc" } as const;

export interface PriceListFilters extends ListParams<
  (typeof PRICE_LIST_SORT_COLUMNS)[number]
> {
  archived: boolean;
}

export interface PriceFilters extends ListParams<
  (typeof PRICE_SORT_COLUMNS)[number]
> {
  missing: boolean;
}

export function readPriceListFilters(input: unknown): PriceListFilters {
  return {
    ...readListParams(input, {
      sortColumns: PRICE_LIST_SORT_COLUMNS,
      defaultSort: BY_NAME,
    }),
    archived: readArchivedFilter(input),
  };
}

export function readPriceFilters(input: unknown): PriceFilters {
  return {
    ...readListParams(input, {
      sortColumns: PRICE_SORT_COLUMNS,
      defaultSort: BY_NAME,
    }),
    missing:
      valueOrUndefined(z.literal("true"), toRecord(input).missing) === "true",
  };
}
