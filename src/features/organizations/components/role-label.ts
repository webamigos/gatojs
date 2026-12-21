import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import type { CatalogRole } from "@/shared/lib/auth/role-catalog";
import { ORG_ROLES, type OrgRole } from "@/shared/lib/auth/roles";

export type RoleLabelTranslator = (
  key: string,
  values?: Record<string, string>,
) => string;

const BUILT_IN_ROLES: readonly OrgRole[] = [
  ORG_ROLES.OWNER,
  ORG_ROLES.ADMIN,
  ORG_ROLES.MEMBER,
];

export interface RoleLabelCatalog {
  readonly roles: readonly Pick<CatalogRole, "name" | "builtIn" | "label">[];
}

export function defaultInviteRole(roles: readonly string[]): string {
  if (roles.includes(ORG_ROLES.MEMBER)) {
    return ORG_ROLES.MEMBER;
  }
  return roles[0] ?? ORG_ROLES.MEMBER;
}

export function roleLabel(input: {
  role: string;
  locale: string;
  defaultLocale: string;
  catalog: RoleLabelCatalog;
  t: RoleLabelTranslator;
}): string {
  const declared = input.catalog.roles.find((role) => role.name === input.role);
  if (declared === undefined) {
    return input.t("role-unknown", { role: input.role });
  }
  if (declared.builtIn) {
    return input.t(`role.${declared.name}`);
  }
  return (
    declared.label[input.locale] ??
    declared.label[input.defaultLocale] ??
    declared.name
  );
}

export function labelCatalog(config: GatoConfig): RoleLabelCatalog {
  const builtIn = BUILT_IN_ROLES.map((name) => ({
    name,
    builtIn: true,
    label: {},
  }));
  const custom = Object.entries(config.organizationRoles ?? {}).map(
    ([name, declaration]) => ({
      name,
      builtIn: false,
      label: { ...declaration.label },
    }),
  );
  return { roles: [...builtIn, ...custom] };
}
