import type { OrgContext } from "@/shared/lib/auth/org-context";
import { roleCatalog } from "@/shared/lib/auth/project-roles";
import { resolveMemberRole } from "@/shared/lib/auth/role-catalog";
import { USER_ROLES } from "@/shared/lib/auth/roles";

export function memberContext(
  { organizationId, timezone }: { organizationId: string; timezone: string },
  { userId, role }: { userId: string; role: string },
): OrgContext {
  const { base, name } = resolveMemberRole(roleCatalog, role);
  return {
    userId,
    organizationId,
    orgRole: base,
    memberRole: name,
    userRole: USER_ROLES.USER,
    serviceMode: false,
    impersonatedBy: null,
    timezone,
  };
}
