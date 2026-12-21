import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import type { CatalogRole, RoleCatalog } from "@/shared/lib/auth/role-catalog";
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

const NO_PERMISSIONS: ReadonlySet<string> = new Set();

export function roleLabel(input: {
  role: string;
  locale: string;
  defaultLocale: string;
  catalog: RoleCatalog;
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

export function labelCatalog(config: GatoConfig): RoleCatalog {
  const builtIn = BUILT_IN_ROLES.map((name): CatalogRole => ({
    name,
    base: name,
    builtIn: true,
    ownerOnly: false,
    permissions: NO_PERMISSIONS,
    label: {},
  }));
  const custom = Object.entries(config.organizationRoles ?? {}).map(
    ([name, declaration]): CatalogRole => ({
      name,
      base: declaration.base,
      builtIn: false,
      ownerOnly: declaration.ownerOnly === true,
      permissions: NO_PERMISSIONS,
      label: { ...declaration.label },
    }),
  );
  return { roles: [...builtIn, ...custom] };
}
