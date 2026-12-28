import { env } from "@/env";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { canAccessModule, moduleByKey } from "@/shared/lib/auth/permissions";

export function canOpenModule(context: OrgContext, key: string): boolean {
  const moduleDef = moduleByKey(key);
  return (
    moduleDef !== null &&
    canAccessModule(moduleDef, { ...context, multiOrg: env.MULTI_ORG })
  );
}
