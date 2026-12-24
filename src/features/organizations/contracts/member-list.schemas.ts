import { z } from "zod";
import {
  type ListParams,
  type ListParamsOptions,
  readListParams,
  toRecord,
  valueOrUndefined,
} from "@/shared/lib/list/list-params";

export const MEMBER_LIST_SORT_COLUMNS = [
  "name",
  "email",
  "role",
  "status",
  "joinedAt",
] as const;

export type MemberListSortColumn = (typeof MEMBER_LIST_SORT_COLUMNS)[number];

export type MemberListStatus = "suspended";

export interface MemberListFilters extends ListParams<MemberListSortColumn> {
  status: MemberListStatus | undefined;
}

const MEMBER_LIST_OPTIONS: ListParamsOptions<MemberListSortColumn> = {
  sortColumns: MEMBER_LIST_SORT_COLUMNS,
  defaultSort: { sortBy: "joinedAt", sortDir: "asc" },
};

const statusSchema = z.literal("suspended");

export function readMemberListFilters(input: unknown): MemberListFilters {
  return {
    ...readListParams(input, MEMBER_LIST_OPTIONS),
    status: valueOrUndefined(statusSchema, toRecord(input).status),
  };
}
