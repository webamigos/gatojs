import type { Prisma } from "@/generated/prisma/client";
import { isSuspended } from "@/shared/lib/auth/account-status";
import {
  activeUserWhere,
  suspendedUserWhere,
} from "@/shared/lib/auth/account-status-where";
import { roleCatalog } from "@/shared/lib/auth/project-roles";
import {
  assignableRoles,
  type RoleAssignmentActor,
} from "@/shared/lib/auth/role-assignment";
import { defineListSource } from "@/shared/lib/list/list-export";
import type { SortDirection } from "@/shared/lib/list/list-params";
import type { ListGroup, LoadPageInput } from "@/shared/lib/list/load-page";
import { prisma } from "@/shared/lib/prisma";
import {
  type MemberListFilters,
  type MemberListSortColumn,
  readMemberListFilters,
} from "../contracts/member-list.schemas";
import type { OrganizationMemberListItem } from "../contracts/organization-members.types";
import { memberListWhere } from "./queries/member-list-where";

const MEMBER_SELECT = {
  id: true,
  role: true,
  createdAt: true,
  user: {
    select: {
      id: true,
      name: true,
      email: true,
      banned: true,
      banExpires: true,
    },
  },
} satisfies Prisma.MemberSelect;

type MemberRecord = Prisma.MemberGetPayload<{ select: typeof MEMBER_SELECT }>;

type MemberGroup = ListGroup<OrganizationMemberListItem>;

interface MemberViewer {
  userId: string;
  actor: RoleAssignmentActor;
}

interface MemberListScope {
  where: Prisma.MemberWhereInput;
  viewer: MemberViewer;
  now: Date;
}

const MEMBER_ORDER: Record<
  Exclude<MemberListSortColumn, "status">,
  (sortDir: SortDirection) => Prisma.MemberOrderByWithRelationInput
> = {
  name: (sortDir) => ({ user: { name: sortDir } }),
  email: (sortDir) => ({ user: { email: sortDir } }),
  role: (sortDir) => ({ role: sortDir }),
  joinedAt: (sortDir) => ({ createdAt: sortDir }),
};

export function rolesAssignableTo(
  actor: RoleAssignmentActor,
  targetCurrentRole: string | null,
): string[] {
  return assignableRoles({ catalog: roleCatalog, actor, targetCurrentRole });
}

function toMemberRow(
  { id, role, createdAt, user }: MemberRecord,
  { userId, actor }: MemberViewer,
  now: Date,
): OrganizationMemberListItem {
  return {
    memberId: id,
    userId: user.id,
    name: user.name,
    email: user.email,
    role,
    suspended: isSuspended(user, now),
    assignableRoles: user.id === userId ? [] : rolesAssignableTo(actor, role),
    joinedAt: createdAt.toISOString(),
  };
}

function membersGroup(
  { where, viewer, now }: MemberListScope,
  groupWhere: Prisma.UserWhereInput,
  sort: Prisma.MemberOrderByWithRelationInput[] = [],
): MemberGroup {
  const matching = { ...where, AND: { user: groupWhere } };
  return {
    count: () => prisma.member.count({ where: matching }),
    find: async (window) => {
      const members = await prisma.member.findMany({
        ...window,
        where: matching,
        orderBy: [...sort, { createdAt: "desc" }, { id: "asc" }],
        select: MEMBER_SELECT,
      });
      return members.map((member) => toMemberRow(member, viewer, now));
    },
  };
}

function memberGroups(
  { sortBy, sortDir }: MemberListFilters,
  scope: MemberListScope,
): LoadPageInput<OrganizationMemberListItem>["groups"] {
  if (sortBy === "status") {
    const active = membersGroup(scope, activeUserWhere(scope.now));
    const suspended = membersGroup(scope, suspendedUserWhere(scope.now));
    return sortDir === "asc" ? [active, suspended] : [suspended, active];
  }
  return [membersGroup(scope, {}, [MEMBER_ORDER[sortBy](sortDir)])];
}

export const memberList = defineListSource<OrganizationMemberListItem>({
  module: "organizations",
  groups: ({ userId, organizationId, userRole, memberRole }, input) => {
    const now = new Date();
    const filters = readMemberListFilters(input);
    return memberGroups(filters, {
      where: memberListWhere(organizationId, filters, now),
      viewer: { userId, actor: { userRole, memberRole: memberRole ?? null } },
      now,
    });
  },
});
