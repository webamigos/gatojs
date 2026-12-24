import "server-only";

import { notFound } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { getAdminUserOrNull } from "@/shared/lib/auth/helpers";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { isSuspended } from "@/shared/lib/auth/account-status";
import {
  activeUserWhere,
  suspendedUserWhere,
} from "@/shared/lib/auth/account-status-where";
import { isGlobalAdmin, toUserRole } from "@/shared/lib/auth/roles";
import type { SortDirection } from "@/shared/lib/list/list-params";
import {
  loadPage,
  type ListGroup,
  type LoadPageInput,
} from "@/shared/lib/list/load-page";
import type { PaginatedResult } from "@/shared/types/common";
import type { UserAccountListItem } from "../../contracts/user-account.types";
import {
  readUserListFilters,
  type UserListFilters,
} from "../../contracts/user-list.schemas";
import { userListWhere } from "./user-list-where";

const ACCOUNT_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  emailVerified: true,
  createdAt: true,
  banned: true,
  banReason: true,
  banExpires: true,
  twoFactorEnabled: true,
} satisfies Prisma.UserSelect;

type AccountRow = Prisma.UserGetPayload<{ select: typeof ACCOUNT_SELECT }>;

type AccountGroup = ListGroup<UserAccountListItem>;

interface AccountListScope {
  organizationId: string;
  where: Prisma.UserWhereInput;
  now: Date;
}

function accountWithRoleSelect(organizationId: string) {
  return {
    ...ACCOUNT_SELECT,
    members: {
      where: { organizationId },
      select: { role: true },
      take: 1,
    },
  } satisfies Prisma.UserSelect;
}

function toListItem(
  { banned, banReason, banExpires, ...user }: AccountRow,
  organizationRole: string | null,
  now: Date,
): UserAccountListItem {
  const suspended = isSuspended({ banned, banExpires }, now);
  return {
    ...user,
    role: toUserRole(user.role),
    suspended,
    banReason: suspended ? banReason : null,
    banExpires: suspended ? banExpires : null,
    organizationRole,
    twoFactorEnabled: user.twoFactorEnabled ?? false,
  };
}

function toListItems(
  users: (AccountRow & { members: { role: string }[] })[],
  now: Date,
): UserAccountListItem[] {
  return users.map(({ members, ...user }) =>
    toListItem(user, members[0]?.role ?? null, now),
  );
}

function usersGroup(
  { organizationId, where, now }: AccountListScope,
  groupWhere: Prisma.UserWhereInput,
  sort: Prisma.UserOrderByWithRelationInput[] = [],
): AccountGroup {
  const matching = { AND: [where, groupWhere] };
  return {
    count: () => prisma.user.count({ where: matching }),
    find: async (window) => {
      const users = await prisma.user.findMany({
        ...window,
        where: matching,
        orderBy: [...sort, { createdAt: "desc" }, { id: "asc" }],
        select: accountWithRoleSelect(organizationId),
      });
      return toListItems(users, now);
    },
  };
}

function membersGroup(
  { organizationId, where, now }: AccountListScope,
  sortDir: SortDirection,
): AccountGroup {
  const matching = { organizationId, user: where };
  return {
    count: () => prisma.member.count({ where: matching }),
    find: async (window) => {
      const members = await prisma.member.findMany({
        ...window,
        where: matching,
        orderBy: [
          { role: sortDir },
          { user: { createdAt: "desc" } },
          { userId: "asc" },
        ],
        select: { role: true, user: { select: ACCOUNT_SELECT } },
      });
      return members.map(({ role, user }) => toListItem(user, role, now));
    },
  };
}

function inDirection(
  sortDir: SortDirection,
  lower: AccountGroup,
  higher: AccountGroup,
): readonly [AccountGroup, AccountGroup] {
  return sortDir === "asc" ? [lower, higher] : [higher, lower];
}

function accountGroups(
  { sortBy, sortDir }: UserListFilters,
  scope: AccountListScope,
): LoadPageInput<UserAccountListItem>["groups"] {
  if (sortBy === "status") {
    return inDirection(
      sortDir,
      usersGroup(scope, activeUserWhere(scope.now)),
      usersGroup(scope, suspendedUserWhere(scope.now)),
    );
  }
  if (sortBy === "organizationRole") {
    const { organizationId } = scope;
    return inDirection(
      sortDir,
      usersGroup(scope, { members: { none: { organizationId } } }),
      membersGroup(scope, sortDir),
    );
  }
  return [usersGroup(scope, {}, [{ [sortBy]: sortDir }])];
}

export async function listUserAccountsQuery(
  input: unknown,
): Promise<PaginatedResult<UserAccountListItem>> {
  const { userRole, organizationId } = await getOrgContext();
  const admin = await getAdminUserOrNull();
  if (!isGlobalAdmin(userRole) || !admin) {
    notFound();
  }

  const now = new Date();
  const filters = readUserListFilters(input);
  const where = userListWhere(filters, now);
  return loadPage({
    page: filters.page,
    pageSize: filters.pageSize,
    groups: accountGroups(filters, { organizationId, where, now }),
  });
}
