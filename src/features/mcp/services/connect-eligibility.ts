import { isSuspended } from "@/shared/lib/auth/account-status";
import { can } from "@/shared/lib/auth/permissions";
import { roleCatalog } from "@/shared/lib/auth/project-roles";
import { resolveMemberRole } from "@/shared/lib/auth/role-catalog";
import { USER_ROLES } from "@/shared/lib/auth/roles";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";

// WHY: an app acts with the role in the organization, so a global admin gets nothing extra here.
export function roleMayConnect(role: string): boolean {
  const { name, base } = resolveMemberRole(roleCatalog, role);
  return can(
    { userRole: USER_ROLES.USER, orgRole: base, memberRole: name },
    "mcp.connect",
  );
}

export async function mayConnect(
  userId: string,
  organizationId: string,
): Promise<boolean> {
  if (!isId(userId) || !isId(organizationId)) {
    return false;
  }
  const member = await prisma.member.findFirst({
    where: { userId, organizationId },
    select: {
      role: true,
      user: { select: { banned: true, banExpires: true } },
    },
  });
  if (member === null || isSuspended(member.user, new Date())) {
    return false;
  }
  return roleMayConnect(member.role);
}
