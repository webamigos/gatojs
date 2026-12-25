import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type {
  GatoConfig,
  GatoOrganizationRole,
} from "@/shared/lib/modules/gato-config";
import { ORG_ROLES, USER_ROLES } from "./roles";

const ROLE_NAME_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
const PERMISSION_KEY_PATTERN =
  /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const MAX_CUSTOM_ROLES = 20;
const MAX_LABEL_LENGTH = 40;

const BUILT_IN_ROLE_NAMES: readonly string[] = Object.values(ORG_ROLES);
const GLOBAL_ROLE_NAMES: readonly string[] = [
  USER_ROLES.USER,
  USER_ROLES.SUPERADMIN,
];
const ALLOWED_BASES: readonly string[] = [ORG_ROLES.MEMBER, ORG_ROLES.ADMIN];

function roleNameProblem(name: string): string | undefined {
  const path = `organizationRoles.${name}`;
  if (BUILT_IN_ROLE_NAMES.includes(name)) {
    return `${path}: owner, admin and member are built-in roles; change their permissions under modules.<module>.permissions`;
  }
  if (GLOBAL_ROLE_NAMES.includes(name)) {
    return `${path}: user and superadmin are global roles and cannot be organization roles`;
  }
  if (!ROLE_NAME_PATTERN.test(name)) {
    return `${path}: a role name is 1 to 32 characters: a lowercase letter, then lowercase letters, digits or hyphens`;
  }
  return undefined;
}

function permissionOwners(modules: readonly ModuleDef[]): Map<string, string> {
  return new Map(
    modules.flatMap((moduleDef) =>
      Object.keys(moduleDef.permissions ?? {}).map((key): [string, string] => [
        key,
        moduleDef.key,
      ]),
    ),
  );
}

function rolePermissionProblems(
  path: string,
  permissions: readonly string[],
  owners: ReadonlyMap<string, string>,
  config: GatoConfig,
): string[] {
  const seen = new Set<string>();
  return permissions.flatMap((permission) => {
    if (seen.has(permission)) {
      return [`${path}: duplicate permission: ${permission}`];
    }
    seen.add(permission);
    const owner = owners.get(permission);
    if (owner === undefined) {
      return [`${path}: unknown permission: ${permission}`];
    }
    if (config.modules?.[owner]?.enabled === false) {
      return [`${path}: ${permission} belongs to the disabled module ${owner}`];
    }
    return [];
  });
}

function labelProblems(
  path: string,
  label: Partial<Record<string, string>>,
  projectLocales: readonly string[],
): string[] {
  const perLocale = projectLocales.flatMap((locale) => {
    const text = Object.hasOwn(label, locale) ? label[locale] : undefined;
    if (text === undefined) {
      return [
        `${path}.${locale}: a label is required for every project locale`,
      ];
    }
    if (text.trim() === "" || text.length > MAX_LABEL_LENGTH) {
      return [`${path}.${locale}: a label is 1 to 40 characters`];
    }
    return [];
  });
  const foreign = Object.keys(label)
    .filter((locale) => !projectLocales.includes(locale))
    .map((locale) => `${path}.${locale}: ${locale} is not a project locale`);
  return [...perLocale, ...foreign];
}

function roleProblems(
  name: string,
  role: GatoOrganizationRole,
  owners: ReadonlyMap<string, string>,
  config: GatoConfig,
  projectLocales: readonly string[],
): string[] {
  const path = `organizationRoles.${name}`;
  const nameProblem = roleNameProblem(name);
  return [
    ...(nameProblem === undefined ? [] : [nameProblem]),
    ...(ALLOWED_BASES.includes(role.base)
      ? []
      : [`${path}.base: must be "member" or "admin"`]),
    ...rolePermissionProblems(
      `${path}.permissions`,
      role.permissions,
      owners,
      config,
    ),
    ...labelProblems(`${path}.label`, role.label, projectLocales),
    ...(role.ownerOnly === undefined || role.ownerOnly === true
      ? []
      : [`${path}.ownerOnly: must be true or left out`]),
  ];
}

export function roleCountProblems(config: GatoConfig): string[] {
  return Object.keys(config.organizationRoles ?? {}).length > MAX_CUSTOM_ROLES
    ? [`organizationRoles: at most ${MAX_CUSTOM_ROLES} roles`]
    : [];
}

export function organizationRolesProblems(
  config: GatoConfig,
  modules: readonly ModuleDef[],
  projectLocales: readonly string[],
): string[] {
  const roles = Object.entries(config.organizationRoles ?? {});
  const owners = permissionOwners(modules);
  return [
    ...roleCountProblems(config),
    ...roles.flatMap(([name, role]) =>
      roleProblems(name, role, owners, config, projectLocales),
    ),
  ];
}

function resourceOf(permissionKey: string): string {
  return permissionKey.slice(0, permissionKey.indexOf("."));
}

export function permissionKeyProblems(modules: readonly ModuleDef[]): string[] {
  const resourceModules = new Map<string, string[]>();
  const formatProblems = modules.flatMap((moduleDef) =>
    Object.keys(moduleDef.permissions ?? {}).flatMap((permissionKey) => {
      if (!PERMISSION_KEY_PATTERN.test(permissionKey)) {
        return [
          `modules ${moduleDef.key}: permission key ${permissionKey} is not <resource>.<action> in lowercase kebab-case`,
        ];
      }
      const resource = resourceOf(permissionKey);
      const declaredBy = resourceModules.get(resource) ?? [];
      if (!declaredBy.includes(moduleDef.key)) {
        resourceModules.set(resource, [...declaredBy, moduleDef.key]);
      }
      return [];
    }),
  );
  const sharedResources = [...resourceModules.entries()]
    .filter(([, declaredBy]) => declaredBy.length > 1)
    .map(
      ([resource, declaredBy]) =>
        `permission resource ${resource} is declared by more than one module: ${declaredBy.join(", ")}`,
    );
  return [...formatProblems, ...sharedResources];
}

function isModuleAccessPath(path: string): boolean {
  return (
    path.endsWith(".access.roles") || path.endsWith(".access.multiOrgRoles")
  );
}

function isCustomRole(config: GatoConfig, name: string): boolean {
  return (
    !GLOBAL_ROLE_NAMES.includes(name) &&
    Object.hasOwn(config.organizationRoles ?? {}, name)
  );
}

export function roleNameProblems(
  path: string,
  roles: readonly string[] | undefined,
  config: GatoConfig,
): string[] {
  return (roles ?? []).flatMap((role) => {
    if (BUILT_IN_ROLE_NAMES.includes(role)) {
      return [];
    }
    if (!isCustomRole(config, role)) {
      return [`${path}: unknown role: ${role}`];
    }
    if (isModuleAccessPath(path)) {
      return [
        `${path}: ${role} is not a built-in role; module access uses built-in roles and a custom role passes through its base`,
      ];
    }
    return [
      `${path}: ${role} is not a built-in role; grant it in organizationRoles.${role}.permissions`,
    ];
  });
}
