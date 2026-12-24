import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { isSuspended } from "@/shared/lib/auth/account-status";
import {
  activeUserWhere,
  suspendedUserWhere,
} from "@/shared/lib/auth/account-status-where";
import type { OrgRole } from "@/shared/lib/auth/roles";
import { roleCatalog } from "@/shared/lib/auth/project-roles";
import {
  assignableRoles,
  type RoleAssignmentActor,
} from "@/shared/lib/auth/role-assignment";
import type { SortDirection } from "@/shared/lib/list/list-params";
import {
  loadPage,
  type ListGroup,
  type LoadPageInput,
} from "@/shared/lib/list/load-page";
import type { PaginatedResult } from "@/shared/types/common";
import type {
  OrganizationInvitationRow,
  OrganizationMemberListItem,
} from "../../contracts/organization-members.types";
import {
  type MemberListFilters,
  type MemberListSortColumn,
  readMemberListFilters,
} from "../../contracts/member-list.schemas";
import { memberListWhere } from "./member-list-where";

export interface OrganizationMembersPage {
  organizationName: string;
  currentUserId: string;
  currentRole: OrgRole;
  members: PaginatedResult<OrganizationMemberListItem>;
  invitations: OrganizationInvitationRow[];
  inviteRoles: string[];
}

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

const PENDING_INVITATIONS = {
  where: { status: "pending" },
  orderBy: { createdAt: "desc" },
  select: {
    id: true,
    email: true,
    role: true,
    status: true,
    expiresAt: true,
  },
} satisfies Prisma.InvitationFindManyArgs;

type MemberRecord = Prisma.MemberGetPayload<{ select: typeof MEMBER_SELECT }>;

type InvitationRecord = Prisma.InvitationGetPayload<{
  select: typeof PENDING_INVITATIONS.select;
}>;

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

function rolesAssignableTo(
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

function toInvitationRow(
  { id, email, role, status, expiresAt }: InvitationRecord,
  now: Date,
): OrganizationInvitationRow {
  return {
    id,
    email,
    role,
    status,
    expiresAt: expiresAt?.toISOString() ?? null,
    expired: (expiresAt?.getTime() ?? 0) <= now.getTime(),
  };
}

async function readPendingInvitations(
  organizationId: string,
  now: Date,
): Promise<OrganizationInvitationRow[]> {
  const invitations = await prisma.invitation.findMany({
    ...PENDING_INVITATIONS,
    where: { ...PENDING_INVITATIONS.where, organizationId },
  });
  return invitations.map((invitation) => toInvitationRow(invitation, now));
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

export async function listOrganizationMembersQuery(
  input: unknown,
): Promise<OrganizationMembersPage> {
  const { userId, organizationId, orgRole, memberRole, userRole } =
    await getOrgContext();
  const actor: RoleAssignmentActor = {
    userRole,
    memberRole: memberRole ?? null,
  };

  const inviteRoles = rolesAssignableTo(actor, null);
  const now = new Date();
  const filters = readMemberListFilters(input);
  const scope: MemberListScope = {
    where: memberListWhere(organizationId, filters, now),
    viewer: { userId, actor },
    now,
  };

  const [organization, invitations, members] = await Promise.all([
    prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { name: true },
    }),
    inviteRoles.length > 0 ? readPendingInvitations(organizationId, now) : [],
    loadPage({
      page: filters.page,
      pageSize: filters.pageSize,
      groups: memberGroups(filters, scope),
    }),
  ]);

  return {
    organizationName: organization.name,
    currentUserId: userId,
    currentRole: orgRole,
    members,
    invitations,
    inviteRoles,
  };
}
