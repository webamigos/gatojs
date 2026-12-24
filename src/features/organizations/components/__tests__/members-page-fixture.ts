import type { PaginatedResult } from "@/shared/types/common";
import type { MemberListFilters } from "../../contracts/member-list.schemas";
import type {
  OrganizationMemberListItem,
  OrganizationMemberRow,
} from "../../contracts/organization-members.types";

export const OLDEST_FIRST: MemberListFilters = {
  page: 1,
  pageSize: 50,
  sortBy: "joinedAt",
  sortDir: "asc",
  search: undefined,
  status: undefined,
};

export function onlyPage(
  members: (OrganizationMemberRow & { joinedAt?: string })[],
): PaginatedResult<OrganizationMemberListItem> {
  return {
    items: members.map((member) => ({
      joinedAt: "2026-02-03T04:05:06.000Z",
      ...member,
    })),
    totalItems: members.length,
    totalPages: members.length === 0 ? 0 : 1,
    currentPage: 1,
    pageSize: 50,
  };
}
