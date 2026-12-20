import "server-only";
import { notFound } from "next/navigation";
import type { PermissionKey } from "@/extension-points.generated";
import { env } from "@/env";
import type { OrgContext } from "./org-context";
import {
  decideModuleAccess,
  decidePermissionKey,
  permissionModule,
  recordPermission,
  type ModuleDecision,
} from "./permissions";
import { resolveOrgContext } from "./require-module-access";

function decide(context: OrgContext, key: PermissionKey): ModuleDecision {
  const moduleDef = permissionModule(key);
  if (moduleDef === null) {
    return { allowed: false, reason: "module-unknown" };
  }
  const moduleDecision = decideModuleAccess(moduleDef, {
    userRole: context.userRole,
    orgRole: context.orgRole,
    memberRole: context.memberRole,
    multiOrg: env.MULTI_ORG,
  });
  if (!moduleDecision.allowed) {
    return moduleDecision;
  }
  return decidePermissionKey(context, key);
}

export async function checkPermission(
  key: PermissionKey,
): Promise<OrgContext | null> {
  const context = await resolveOrgContext();
  const decision = decide(context, key);
  recordPermission("checkPermission", key, context, decision);
  return decision.allowed ? context : null;
}

export async function requirePermission(
  key: PermissionKey,
): Promise<OrgContext> {
  const context = await resolveOrgContext();
  const decision = decide(context, key);
  recordPermission("requirePermission", key, context, decision);
  if (!decision.allowed) {
    notFound();
  }
  return context;
}
