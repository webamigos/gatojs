import type { Prisma } from "@/generated/prisma/client";
import { suspendedUserWhere } from "@/shared/lib/auth/account-status-where";
import { accountSearchWhere } from "@/shared/lib/list/account-search-where";
import type { MemberListFilters } from "../../contracts/member-list.schemas";

export type MemberListConditions = Pick<MemberListFilters, "search" | "status">;

export function memberListWhere(
  organizationId: string,
  { search, status }: MemberListConditions,
  now: Date,
): Prisma.MemberWhereInput {
  return {
    organizationId,
    user: {
      AND: [
        search === undefined ? {} : accountSearchWhere(search),
        status === undefined ? {} : suspendedUserWhere(now),
      ],
    },
  };
}
