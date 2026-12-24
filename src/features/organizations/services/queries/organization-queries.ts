import { prisma } from "@/shared/lib/prisma";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { isSuspended } from "@/shared/lib/auth/account-status";
import type { OrgRole } from "@/shared/lib/auth/roles";
import { roleCatalog } from "@/shared/lib/auth/project-roles";
import {
  assignableRoles,
  type RoleAssignmentActor,
} from "@/shared/lib/auth/role-assignment";
import type {
  OrganizationInvitationRow,
  OrganizationMemberRow,
} from "../../contracts/organization-members.types";

export interface OrganizationMembersData {
  organizationName: string;
  currentUserId: string;
  currentRole: OrgRole;
  members: OrganizationMemberRow[];
  invitations: OrganizationInvitationRow[];
  inviteRoles: string[];
}

function rolesAssignableTo(
  actor: RoleAssignmentActor,
  targetCurrentRole: string | null,
): string[] {
  return assignableRoles({ catalog: roleCatalog, actor, targetCurrentRole });
}

export async function getOrganizationMembersQuery(): Promise<OrganizationMembersData> {
  const { userId, organizationId, orgRole, memberRole, userRole } =
    await getOrgContext();
  const actor: RoleAssignmentActor = {
    userRole,
    memberRole: memberRole ?? null,
  };

  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: {
      name: true,
      members: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          role: true,
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              banned: true,
              banExpires: true,
            },
          },
        },
      },
      invitations: {
        where: { status: "pending" },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          email: true,
          role: true,
          status: true,
          expiresAt: true,
        },
      },
    },
  });

  const now = new Date();
  return {
    organizationName: organization.name,
    currentUserId: userId,
    currentRole: orgRole,
    members: organization.members.map((member) => ({
      memberId: member.id,
      userId: member.user.id,
      name: member.user.name,
      email: member.user.email,
      role: member.role,
      suspended: isSuspended(member.user, now),
      assignableRoles:
        member.user.id === userId ? [] : rolesAssignableTo(actor, member.role),
    })),
    invitations: organization.invitations.map((invitation) => ({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      expiresAt: invitation.expiresAt?.toISOString() ?? null,
      expired: (invitation.expiresAt?.getTime() ?? 0) <= now.getTime(),
    })),
    inviteRoles: rolesAssignableTo(actor, null),
  };
}
