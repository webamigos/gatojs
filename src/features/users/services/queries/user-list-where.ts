import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { suspendedUserWhere } from "@/shared/lib/auth/account-status-where";
import { accountSearchWhere } from "@/shared/lib/list/account-search-where";
import type { UserListFilters } from "../../contracts/user-list.schemas";

export function userListWhere(
  { search, status }: Pick<UserListFilters, "search" | "status">,
  now: Date,
): Prisma.UserWhereInput {
  return {
    AND: [
      search === undefined ? {} : accountSearchWhere(search),
      status === undefined ? {} : suspendedUserWhere(now),
    ],
  };
}
