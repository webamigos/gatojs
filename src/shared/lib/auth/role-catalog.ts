import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import { ORG_ROLES, type OrgRole } from "./roles";

export interface CatalogRole {
  name: string;
  base: OrgRole;
  builtIn: boolean;
  ownerOnly: boolean;
  permissions: ReadonlySet<string>;
  label: Partial<Record<string, string>>;
}

export interface RoleCatalog {
  readonly roles: readonly CatalogRole[];
}

export interface ResolvedRole {
  name: string;
  base: OrgRole;
  known: boolean;
}

const BUILT_IN_ROLES: readonly OrgRole[] = [
  ORG_ROLES.OWNER,
  ORG_ROLES.ADMIN,
  ORG_ROLES.MEMBER,
];

function defaultPermissionsOf(
  modules: readonly ModuleDef[],
  role: OrgRole,
): Set<string> {
  return new Set(
    modules.flatMap((moduleDef) =>
      Object.entries(moduleDef.permissions ?? {})
        .filter(([, permission]) => permission.defaultRoles.includes(role))
        .map(([key]) => key),
    ),
  );
}

export function buildRoleCatalog(input: {
  config: GatoConfig;
  modules: readonly ModuleDef[];
}): RoleCatalog {
  const builtIn = BUILT_IN_ROLES.map((role): CatalogRole => ({
    name: role,
    base: role,
    builtIn: true,
    ownerOnly: false,
    permissions: defaultPermissionsOf(input.modules, role),
    label: {},
  }));
  const custom = Object.entries(input.config.organizationRoles ?? {}).map(
    ([name, declaration]): CatalogRole => {
      const basePermissions =
        builtIn.find((role) => role.name === declaration.base)?.permissions ??
        new Set<string>();
      return {
        name,
        base: declaration.base,
        builtIn: false,
        ownerOnly: declaration.ownerOnly === true,
        permissions: new Set([...basePermissions, ...declaration.permissions]),
        label: { ...declaration.label },
      };
    },
  );
  return { roles: [...builtIn, ...custom] };
}

function findRole(catalog: RoleCatalog, name: string): CatalogRole | undefined {
  return catalog.roles.find((role) => role.name === name);
}

export function resolveMemberRole(
  catalog: RoleCatalog,
  stored: string | null,
): ResolvedRole {
  const name = stored ?? "";
  const role = findRole(catalog, name);
  if (role === undefined) {
    return { name, base: ORG_ROLES.MEMBER, known: false };
  }
  return { name, base: role.base, known: true };
}

export function isDeclaredRole(
  catalog: RoleCatalog,
  value: unknown,
): value is string {
  return typeof value === "string" && findRole(catalog, value) !== undefined;
}

export function rolePermissions(
  catalog: RoleCatalog,
  name: string,
): ReadonlySet<string> {
  return findRole(catalog, name)?.permissions ?? new Set<string>();
}

export function roleNames(catalog: RoleCatalog): string[] {
  return catalog.roles.map((role) => role.name);
}
