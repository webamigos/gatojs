import {
  isDeclaredRole,
  resolveMemberRole,
  roleNames,
  rolePermissions,
  type RoleCatalog,
} from "./role-catalog";
import { isGlobalAdmin, ORG_ROLES, type UserRole } from "./roles";

export type RoleAssignmentRefusal =
  "INVALID_ORGANIZATION_ROLE" | "ROLE_NOT_ASSIGNABLE";

export interface RoleAssignmentActor {
  userRole: UserRole;
  memberRole: string | null;
}

export type RoleAssignmentDecision =
  { allowed: true } | { allowed: false; code: RoleAssignmentRefusal };

interface AssignmentContext {
  catalog: RoleCatalog;
  actor: RoleAssignmentActor;
  targetCurrentRole: string | null;
}

const ALLOWED: RoleAssignmentDecision = { allowed: true };

function refused(code: RoleAssignmentRefusal): RoleAssignmentDecision {
  return { allowed: false, code };
}

function effectivePermissions(
  catalog: RoleCatalog,
  stored: string | null,
): ReadonlySet<string> {
  const resolved = resolveMemberRole(catalog, stored);
  return rolePermissions(
    catalog,
    resolved.known ? resolved.name : resolved.base,
  );
}

function isSubset(
  part: ReadonlySet<string>,
  whole: ReadonlySet<string>,
): boolean {
  return [...part].every((key) => whole.has(key));
}

export function storedRoleIncludesOwner(stored: string): boolean {
  return stored.split(",").some((part) => part.trim() === ORG_ROLES.OWNER);
}

function isOwnerOnly(catalog: RoleCatalog, name: string): boolean {
  return catalog.roles.some((role) => role.name === name && role.ownerOnly);
}

function decideDeclaredRole(
  { catalog, actor, targetCurrentRole }: AssignmentContext,
  requested: string,
): RoleAssignmentDecision {
  if (requested === ORG_ROLES.OWNER) {
    return refused("ROLE_NOT_ASSIGNABLE");
  }
  if (isGlobalAdmin(actor.userRole)) {
    return targetCurrentRole !== null &&
      storedRoleIncludesOwner(targetCurrentRole)
      ? refused("ROLE_NOT_ASSIGNABLE")
      : ALLOWED;
  }
  if (actor.memberRole === ORG_ROLES.OWNER) {
    return ALLOWED;
  }
  const actorRole = resolveMemberRole(catalog, actor.memberRole);
  if (!actorRole.known || actorRole.base !== ORG_ROLES.ADMIN) {
    return refused("ROLE_NOT_ASSIGNABLE");
  }
  if (isOwnerOnly(catalog, requested)) {
    return refused("ROLE_NOT_ASSIGNABLE");
  }
  const actorPermissions = rolePermissions(catalog, actorRole.name);
  if (!isSubset(rolePermissions(catalog, requested), actorPermissions)) {
    return refused("ROLE_NOT_ASSIGNABLE");
  }
  if (targetCurrentRole === null) {
    return ALLOWED;
  }
  if (
    storedRoleIncludesOwner(targetCurrentRole) ||
    !isSubset(
      effectivePermissions(catalog, targetCurrentRole),
      actorPermissions,
    )
  ) {
    return refused("ROLE_NOT_ASSIGNABLE");
  }
  return ALLOWED;
}

export function decideRoleAssignment(
  input: AssignmentContext & { requestedRole: unknown },
): RoleAssignmentDecision {
  if (!isDeclaredRole(input.catalog, input.requestedRole)) {
    return refused("INVALID_ORGANIZATION_ROLE");
  }
  return decideDeclaredRole(input, input.requestedRole);
}

export function assignableRoles(input: AssignmentContext): string[] {
  return roleNames(input.catalog).filter(
    (name) => decideDeclaredRole(input, name).allowed,
  );
}
