import { modules } from "@/modules.data.generated";
import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import type { PermissionEntryData } from "@/shared/lib/devtools/kinds";
import type {
  ModuleDef,
  ModulePermission,
} from "@/shared/lib/modules/define-module";
import { roleCatalog } from "./project-roles";
import { resolveMemberRole, rolePermissions } from "./role-catalog";
import { isGlobalAdmin, type OrgRole, type UserRole } from "./roles";

export interface AccessContext {
  userRole: UserRole;
  orgRole: OrgRole | null;
  memberRole?: string | null;
  multiOrg: boolean;
}

export type PermissionContext = Pick<
  AccessContext,
  "userRole" | "orgRole" | "memberRole"
>;

export class UnknownPermissionError extends Error {
  name = "UnknownPermissionError";

  constructor(key: string) {
    super(`unknown permission: ${key}`);
  }
}

const registry: readonly ModuleDef[] = modules;

function ownsPath(moduleDef: ModuleDef, path: string): boolean {
  return moduleDef.routePrefixes.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  );
}

export function moduleForPath(path: string): ModuleDef | null {
  return registry.find((moduleDef) => ownsPath(moduleDef, path)) ?? null;
}

export function moduleByKey(key: string): ModuleDef | null {
  return registry.find((moduleDef) => moduleDef.key === key) ?? null;
}

export type PermissionReason = PermissionEntryData["reason"];

export interface ModuleDecision {
  allowed: boolean;
  reason: PermissionReason;
}

export function decideModuleAccess(
  moduleDef: ModuleDef,
  context: AccessContext,
): ModuleDecision {
  if (isGlobalAdmin(context.userRole)) {
    return { allowed: true, reason: "global-admin" };
  }
  if (moduleDef.public) {
    return { allowed: true, reason: "module-public" };
  }
  const { orgRole } = context;
  if (orgRole === null) {
    return { allowed: false, reason: "no-org-role" };
  }
  if (moduleDef.adminOnly) {
    return {
      allowed:
        context.multiOrg && moduleDef.multiOrgRoles?.includes(orgRole) === true,
      reason: context.multiOrg ? "multi-org-roles" : "admin-only",
    };
  }
  return {
    allowed: !moduleDef.roles || moduleDef.roles.includes(orgRole),
    reason: "module-roles",
  };
}

export function recordPermission(
  source: PermissionEntryData["source"],
  key: string,
  context: PermissionContext,
  decision: ModuleDecision,
): void {
  devtoolsProbe.record("permission", () => ({
    source,
    key,
    userRole: context.userRole,
    orgRole: context.orgRole,
    memberRole: context.memberRole ?? null,
    allowed: decision.allowed,
    reason: decision.reason,
  }));
}

export function canAccessModule(
  moduleDef: ModuleDef,
  context: AccessContext,
): boolean {
  const decision = decideModuleAccess(moduleDef, context);
  recordPermission("canAccessModule", moduleDef.key, context, decision);
  return decision.allowed;
}

export function canAccessPath(path: string, context: AccessContext): boolean {
  if (isGlobalAdmin(context.userRole)) {
    return true;
  }
  const moduleDef = moduleForPath(path);
  return moduleDef !== null && canAccessModule(moduleDef, context);
}

export function permissionModule(key: string): ModuleDef | null {
  return (
    registry.find((moduleDef) =>
      Object.hasOwn(moduleDef.permissions ?? {}, key),
    ) ?? null
  );
}

function declaredPermission(key: string): ModulePermission | null {
  return permissionModule(key)?.permissions?.[key] ?? null;
}

function roleGrants(
  memberRole: string | null | undefined,
  orgRole: OrgRole,
  key: string,
): boolean {
  if (memberRole === null || memberRole === undefined) {
    return false;
  }
  const resolved = resolveMemberRole(roleCatalog, memberRole);
  return (
    resolved.known &&
    resolved.base === orgRole &&
    rolePermissions(roleCatalog, memberRole).has(key)
  );
}

function decidePermission(
  context: PermissionContext,
  key: string,
  permission: ModulePermission | null,
): ModuleDecision {
  if (permission === null) {
    return { allowed: false, reason: "unknown-permission" };
  }
  if (isGlobalAdmin(context.userRole)) {
    return { allowed: true, reason: "global-admin" };
  }
  const { orgRole } = context;
  if (orgRole === null) {
    return { allowed: false, reason: "no-org-role" };
  }
  if (permission.defaultRoles.includes(orgRole)) {
    return { allowed: true, reason: "default-roles" };
  }
  if (roleGrants(context.memberRole, orgRole, key)) {
    return { allowed: true, reason: "role-grant" };
  }
  return { allowed: false, reason: "default-roles" };
}

export function decidePermissionKey(
  context: PermissionContext,
  key: string,
): ModuleDecision {
  return decidePermission(context, key, declaredPermission(key));
}

export function decidePermissionAccess(
  context: AccessContext,
  key: string,
): ModuleDecision {
  const moduleDef = permissionModule(key);
  if (moduleDef === null) {
    return { allowed: false, reason: "module-unknown" };
  }
  const moduleDecision = decideModuleAccess(moduleDef, context);
  return moduleDecision.allowed
    ? decidePermissionKey(context, key)
    : moduleDecision;
}

export function can(context: PermissionContext, key: string): boolean {
  const permission = declaredPermission(key);
  const decision = decidePermission(context, key, permission);
  recordPermission("can", key, context, decision);
  if (permission === null) {
    throw new UnknownPermissionError(key);
  }
  return decision.allowed;
}
