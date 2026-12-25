import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/routing";
import { env } from "@/env";
import {
  getOrgContext,
  NoOrganizationError,
  type OrgContext,
} from "./org-context";
import {
  decideModuleAccess,
  moduleByKey,
  recordPermission,
  type ModuleDecision,
} from "./permissions";
import { refuseAccess } from "./refuse-access";
import { currentRequestPrincipal } from "./request-principal";

export async function resolveOrgContext(): Promise<OrgContext> {
  try {
    return await getOrgContext();
  } catch (error) {
    if (
      error instanceof NoOrganizationError &&
      currentRequestPrincipal() === null
    ) {
      return redirect({ href: "/no-organization", locale: await getLocale() });
    }
    throw error;
  }
}

interface ModuleAccessResult {
  context: OrgContext;
  decision: ModuleDecision;
}

async function evaluateModuleAccess(
  moduleKey: string,
): Promise<ModuleAccessResult> {
  const context = await resolveOrgContext();
  const moduleDef = moduleByKey(moduleKey);
  const decision: ModuleDecision =
    moduleDef === null
      ? { allowed: false, reason: "module-unknown" }
      : decideModuleAccess(moduleDef, {
          userRole: context.userRole,
          orgRole: context.orgRole,
          multiOrg: env.MULTI_ORG,
        });
  return { context, decision };
}

export async function checkModuleAccess(
  moduleKey: string,
): Promise<OrgContext | null> {
  const { context, decision } = await evaluateModuleAccess(moduleKey);
  recordPermission("checkModuleAccess", moduleKey, context, decision);
  return decision.allowed ? context : null;
}

export async function requireModuleAccess(
  moduleKey: string,
): Promise<OrgContext> {
  const { context, decision } = await evaluateModuleAccess(moduleKey);
  recordPermission("requireModuleAccess", moduleKey, context, decision);
  if (!decision.allowed) {
    refuseAccess(moduleKey);
  }
  return context;
}
