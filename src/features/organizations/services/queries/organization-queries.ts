import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import type { OrgRole } from "@/shared/lib/auth/roles";
import { loadPage } from "@/shared/lib/list/load-page";
import type { PaginatedResult } from "@/shared/types/common";
import type {
  OrganizationInvitationRow,
  OrganizationMemberListItem,
} from "../../contracts/organization-members.types";
import { readMemberListFilters } from "../../contracts/member-list.schemas";
import { memberList, rolesAssignableTo } from "../member-list";

export interface OrganizationMembersPage {
  organizationName: string;
  currentUserId: string;
  currentRole: OrgRole;
  members: PaginatedResult<OrganizationMemberListItem>;
  invitations: OrganizationInvitationRow[];
  inviteRoles: string[];
}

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

type InvitationRecord = Prisma.InvitationGetPayload<{
  select: typeof PENDING_INVITATIONS.select;
}>;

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

export async function listOrganizationMembersQuery(
  input: unknown,
): Promise<OrganizationMembersPage> {
  const context = await getOrgContext();
  const { userId, organizationId, orgRole, memberRole, userRole } = context;
  const inviteRoles = rolesAssignableTo(
    { userRole, memberRole: memberRole ?? null },
    null,
  );
  const { page, pageSize } = readMemberListFilters(input);

  const [organization, invitations, members] = await Promise.all([
    prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { name: true },
    }),
    inviteRoles.length > 0
      ? readPendingInvitations(organizationId, new Date())
      : [],
    loadPage({
      page,
      pageSize,
      groups: memberList.groups(context, input),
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
