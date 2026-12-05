import { USER_ROLES, type UserRole } from "./roles";

export function accountActionRefusal(input: {
  actorId: string;
  actorRole: UserRole;
  targetId: string;
  targetRole: UserRole;
}): "self" | "superadmin-target" | null {
  if (input.actorId === input.targetId) {
    return "self";
  }
  if (
    input.targetRole === USER_ROLES.SUPERADMIN &&
    input.actorRole !== USER_ROLES.SUPERADMIN
  ) {
    return "superadmin-target";
  }
  return null;
}
