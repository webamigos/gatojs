import type { Role } from "better-auth/plugins/access";
import {
  adminAc,
  defaultAc,
  memberAc,
  ownerAc,
} from "better-auth/plugins/organization/access";
import type { RoleCatalog } from "./role-catalog";
import { ORG_ROLES, type OrgRole } from "./roles";

const BUILT_IN_ACCESS: Readonly<Record<OrgRole, Role>> = {
  [ORG_ROLES.OWNER]: ownerAc,
  [ORG_ROLES.ADMIN]: adminAc,
  [ORG_ROLES.MEMBER]: memberAc,
};

export function betterAuthOrganizationRoles(
  catalog: RoleCatalog,
): Record<string, Role> {
  return Object.fromEntries(
    catalog.roles.map((role): [string, Role] => [
      role.name,
      role.builtIn
        ? BUILT_IN_ACCESS[role.base]
        : defaultAc.newRole(BUILT_IN_ACCESS[role.base].statements),
    ]),
  );
}
