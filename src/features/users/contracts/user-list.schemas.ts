import { z } from "zod";
import {
  type ListParams,
  type ListParamsOptions,
  readListParams,
  toRecord,
  valueOrUndefined,
} from "@/shared/lib/list/list-params";

export const USER_LIST_SORT_COLUMNS = [
  "name",
  "email",
  "role",
  "status",
  "createdAt",
  "organizationRole",
] as const;

export type UserListSortColumn = (typeof USER_LIST_SORT_COLUMNS)[number];

export type UserListStatus = "suspended";

export interface UserListFilters extends ListParams<UserListSortColumn> {
  status: UserListStatus | undefined;
}

const USER_LIST_OPTIONS: ListParamsOptions<UserListSortColumn> = {
  sortColumns: USER_LIST_SORT_COLUMNS,
  defaultSort: { sortBy: "createdAt", sortDir: "desc" },
};

const statusSchema = z.literal("suspended");

export function readUserListFilters(input: unknown): UserListFilters {
  return {
    ...readListParams(input, USER_LIST_OPTIONS),
    status: valueOrUndefined(statusSchema, toRecord(input).status),
  };
}
