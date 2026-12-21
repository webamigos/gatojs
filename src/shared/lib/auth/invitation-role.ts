import { prisma } from "@/shared/lib/prisma";
import { roleCatalog } from "./project-roles";
import { isDeclaredRole } from "./role-catalog";
import { ORG_ROLES } from "./roles";

interface AcceptedInvitation {
  invitation: { id: string; organizationId: string; role: string };
}

// WHY: better-auth creates the member from the stored invitation row after this hook,
// so an undeclared role is rewritten in the row itself to join as member.
export async function joinUndeclaredInvitationRoleAsMember({
  invitation,
}: AcceptedInvitation): Promise<void> {
  if (isDeclaredRole(roleCatalog, invitation.role)) {
    return;
  }
  await prisma.invitation.updateMany({
    where: {
      id: invitation.id,
      organizationId: invitation.organizationId,
      status: "pending",
    },
    data: { role: ORG_ROLES.MEMBER },
  });
}
