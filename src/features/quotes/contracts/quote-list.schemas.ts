import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";
import { readArchivedFilter } from "@/shared/lib/list/archived-filter";
import {
  readListParams,
  toRecord,
  valueOrUndefined,
  type ListParams,
} from "@/shared/lib/list/list-params";
import { BUYER_KINDS, type BuyerKind } from "./buyer-kind";
import { statusSchema, type QuoteStatus } from "./quote-status";

const QUOTE_SORT_COLUMNS = ["createdAt", "validUntil"] as const;

export interface QuoteListFilters extends ListParams<
  (typeof QUOTE_SORT_COLUMNS)[number]
> {
  archived: boolean;
  status: QuoteStatus | undefined;
  ownerId: string | undefined;
  companyId: string | undefined;
  buyer: BuyerKind | undefined;
  endsSoon: boolean;
}

export function readQuoteListFilters(input: unknown): QuoteListFilters {
  const { status, ownerId, companyId, buyer, endsSoon } = toRecord(input);
  return {
    ...readListParams(input, {
      sortColumns: QUOTE_SORT_COLUMNS,
      defaultSort: { sortBy: "createdAt", sortDir: "desc" },
    }),
    archived: readArchivedFilter(input),
    status: valueOrUndefined(statusSchema, status),
    ownerId: valueOrUndefined(idSchema, ownerId),
    companyId: valueOrUndefined(idSchema, companyId),
    buyer: valueOrUndefined(z.enum(BUYER_KINDS), buyer),
    endsSoon: valueOrUndefined(z.literal("true"), endsSoon) === "true",
  };
}
