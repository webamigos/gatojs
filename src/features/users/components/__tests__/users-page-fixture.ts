import type { PaginatedResult } from "@/shared/types/common";
import type { UserAccountListItem } from "../../contracts/user-account.types";
import type { UserListFilters } from "../../contracts/user-list.schemas";

export const NEWEST_FIRST: UserListFilters = {
  page: 1,
  pageSize: 50,
  sortBy: "createdAt",
  sortDir: "desc",
  search: undefined,
  status: undefined,
};

export function onlyPage(
  items: UserAccountListItem[],
): PaginatedResult<UserAccountListItem> {
  return {
    items,
    totalItems: items.length,
    totalPages: items.length === 0 ? 0 : 1,
    currentPage: 1,
    pageSize: 50,
  };
}
