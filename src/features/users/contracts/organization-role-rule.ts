import { roleCatalog } from "@/shared/lib/auth/project-roles";
import { decideRoleAssignment } from "@/shared/lib/auth/role-assignment";
import { ORG_ROLES, USER_ROLES, type UserRole } from "@/shared/lib/auth/roles";

export function globalAdminMayAssign(input: {
  requestedRole: unknown;
  targetCurrentRole: string | null;
  actorRole?: UserRole;
}): boolean {
  return decideRoleAssignment({
    catalog: roleCatalog,
    actor: { userRole: input.actorRole ?? USER_ROLES.ADMIN, memberRole: null },
    targetCurrentRole: input.targetCurrentRole,
    requestedRole: input.requestedRole,
  }).allowed;
}

export function storedRoleIncludesOwner(stored: string): boolean {
  return stored.split(",").some((part) => part.trim() === ORG_ROLES.OWNER);
}
