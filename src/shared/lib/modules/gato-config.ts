import type { ComponentType } from "react";
import type {
  EmailTemplateId,
  ModuleKey,
  NavItemId,
  PermissionKey,
  ScheduleId,
  SlotId,
} from "@/extension-points.generated";
import { extensionPoints } from "@/extension-points.generated";
import { locales } from "@/i18n/config";
import type { PerLocale } from "@/i18n/per-locale";
import {
  generatedProjectLocales,
  isProjectLocale,
} from "@/i18n/project-locales";
import {
  organizationRolesProblems,
  permissionKeyProblems,
  roleCountProblems,
  roleNameProblems,
} from "@/shared/lib/auth/role-config";
import type { OrgRole } from "@/shared/lib/auth/roles";
import { normalizeKey } from "@/shared/lib/redaction/sensitive-keys";
import { isIanaTimeZone } from "@/shared/lib/timezone";
import { isHttpsUrlOrRootPath } from "./config-urls";
import type {
  ModuleDef,
  ModuleNavItem,
  ModulePermission,
} from "./define-module";
import { appProblems, type GatoApp } from "./gato-config-app";
import { authProblems, type GatoAuth } from "./gato-config-auth";
import type { GatoDev } from "./gato-config-dev";
import { navGroupProblems, type GatoNavGroup } from "./gato-config-nav";
import { securityProblems, type GatoSecurity } from "./gato-config-security";

export interface GatoNavOverride {
  order?: number;
  hidden?: boolean;
}

export interface GatoModuleAccess {
  roles?: OrgRole[];
  adminOnly?: boolean;
  multiOrgRoles?: OrgRole[];
}

export interface GatoSlotOverride {
  priority: number;
}

export type GatoComponentLoader = () => Promise<{
  default: ComponentType<never>;
}>;

export type GatoComponentOverride =
  | { replace: GatoComponentLoader }
  | { wrap: GatoComponentLoader }
  | { module: string };

export interface GatoScheduleOverride {
  enabled?: boolean;
  cron?: string;
  timezone?: string;
  settings?: Record<string, unknown>;
}

export type GatoEmailLoader = () => Promise<{ default: unknown }>;

export interface GatoEmailOverride {
  replace: GatoEmailLoader;
}

export interface GatoModuleConfig {
  enabled?: boolean;
  nav?: Record<string, GatoNavOverride>;
  access?: GatoModuleAccess;
  permissions?: Record<string, OrgRole[]>;
  slots?: Record<string, Record<string, GatoSlotOverride | null>>;
  components?: Record<string, GatoComponentOverride | null>;
  schedules?: Record<string, GatoScheduleOverride | null>;
  emails?: Record<string, GatoEmailOverride | null>;
}

export interface GatoLogo {
  src: string;
  alt: string;
  width: number;
  height: number;
}

export type EmailColor =
  "background" | "surface" | "text" | "muted" | "accent" | "border";

export type GatoEmailLogo = GatoLogo;

export interface GatoEmailBranding {
  logo?: GatoEmailLogo;
  colors?: Partial<Record<EmailColor, string>>;
  footer?: PerLocale<string>;
}

export interface GatoBranding {
  logo?: GatoLogo;
  email?: GatoEmailBranding;
}

export interface GatoLogging {
  redactKeys?: readonly string[];
}

export interface GatoOrganizationRole {
  base: "member" | "admin";
  label: PerLocale<string>;
  permissions: readonly string[];
  ownerOnly?: boolean;
}

export interface GatoConfig {
  timezone?: string;
  logging?: GatoLogging;
  modules?: Record<string, GatoModuleConfig>;
  branding?: GatoBranding;
  app?: GatoApp;
  security?: GatoSecurity;
  auth?: GatoAuth;
  organizationRoles?: Record<string, GatoOrganizationRole>;
  navGroups?: Record<string, GatoNavGroup>;
  dev?: GatoDev;
}

type CatalogKeyedMap<K extends string, V> = [K] extends [never]
  ? Record<string, never>
  : Partial<Record<K, V>>;

export interface ProjectGatoModuleConfig extends Omit<
  GatoModuleConfig,
  "nav" | "permissions" | "slots" | "components" | "schedules" | "emails"
> {
  nav?: CatalogKeyedMap<NavItemId, GatoNavOverride>;
  permissions?: CatalogKeyedMap<PermissionKey, OrgRole[]>;
  slots?: CatalogKeyedMap<SlotId, Record<string, GatoSlotOverride | null>>;
  schedules?: CatalogKeyedMap<ScheduleId, GatoScheduleOverride | null>;
  emails?: CatalogKeyedMap<EmailTemplateId, GatoEmailOverride | null>;
}

// WHY: a GatoConfig must stay assignable to ProjectGatoConfig, so other strings pass here;
// editors still suggest the known keys and gatoConfigProblems rejects an unknown one at startup.
export type ProjectGatoOrganizationRole = Omit<
  GatoOrganizationRole,
  "permissions"
> & {
  permissions: readonly (PermissionKey | (string & Record<never, never>))[];
};

export type ProjectGatoNavGroup = Omit<GatoNavGroup, "items"> & {
  items: readonly (NavItemId | (string & Record<never, never>))[];
};

export interface ProjectGatoConfig extends Omit<
  GatoConfig,
  "modules" | "organizationRoles" | "navGroups"
> {
  modules?: CatalogKeyedMap<
    ModuleKey | typeof CORE_SLOTS_CONFIG_KEY,
    ProjectGatoModuleConfig
  >;
  organizationRoles?: Record<string, ProjectGatoOrganizationRole>;
  navGroups?: Record<string, ProjectGatoNavGroup>;
}

export interface ModuleEntry<T> {
  module: string;
  value: T;
}

export const emptyGatoConfig: GatoConfig = {};

export const CORE_SLOTS_CONFIG_KEY = "app";

export const UNDISABLEABLE_MODULES: readonly string[] = [
  "auth",
  "organizations",
];

export function defineGatoConfig(config: ProjectGatoConfig): GatoConfig {
  return config;
}

export class GatoConfigError extends Error {
  name = "GatoConfigError";
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(
      `Invalid src/gato.config.ts:\n${problems.map((problem) => `- ${problem}`).join("\n")}`,
    );
    this.problems = problems;
  }
}

function moduleRoleNameProblems(
  key: string,
  moduleConfig: GatoModuleConfig,
  config: GatoConfig,
): string[] {
  const permissionRoles = Object.entries(
    moduleConfig.permissions ?? {},
  ).flatMap(([permissionKey, roles]) =>
    roleNameProblems(
      `modules.${key}.permissions.${permissionKey}`,
      roles,
      config,
    ),
  );
  return [
    ...permissionRoles,
    ...roleNameProblems(
      `modules.${key}.access.roles`,
      moduleConfig.access?.roles,
      config,
    ),
    ...roleNameProblems(
      `modules.${key}.access.multiOrgRoles`,
      moduleConfig.access?.multiOrgRoles,
      config,
    ),
  ];
}

function moduleProblems(
  moduleDef: ModuleDef,
  moduleConfig: GatoModuleConfig,
  config: GatoConfig,
): string[] {
  const key = moduleDef.key;
  const problems: string[] = [];
  if (moduleConfig.enabled === false && UNDISABLEABLE_MODULES.includes(key)) {
    problems.push(`modules.${key}.enabled: ${key} cannot be disabled`);
  }
  const navIds = new Set(moduleDef.nav.map((item) => item.id));
  for (const navId of Object.keys(moduleConfig.nav ?? {})) {
    if (!navIds.has(navId)) {
      problems.push(`modules.${key}.nav.${navId}: unknown nav id: ${navId}`);
    }
  }
  const declaredPermissions = moduleDef.permissions ?? {};
  for (const permissionKey of Object.keys(moduleConfig.permissions ?? {})) {
    if (!Object.hasOwn(declaredPermissions, permissionKey)) {
      problems.push(
        `modules.${key}.permissions.${permissionKey}: unknown permission: ${permissionKey}`,
      );
    }
  }
  const access = moduleConfig.access;
  if (
    access !== undefined &&
    access.roles === undefined &&
    access.adminOnly === undefined &&
    access.multiOrgRoles === undefined
  ) {
    problems.push(
      `modules.${key}.access: access override sets none of roles, adminOnly, multiOrgRoles`,
    );
  }
  if (Object.hasOwn(moduleConfig, "components")) {
    problems.push(
      `modules.${key}.components: component overrides belong in src/gato.components.ts, not src/gato.config.ts`,
    );
  }
  return [
    ...problems,
    ...moduleRoleNameProblems(key, moduleConfig, config),
    ...emailOverrideProblems(moduleDef, moduleConfig),
  ];
}

function emailOverrideProblems(
  moduleDef: ModuleDef,
  moduleConfig: GatoModuleConfig,
): string[] {
  const key = moduleDef.key;
  return Object.keys(moduleConfig.emails ?? {}).flatMap((templateId) => {
    const row = extensionPoints.emails.find(
      (candidate) => candidate.key === templateId,
    );
    if (row === undefined) {
      return [
        `modules.${key}.emails.${templateId}: unknown email template: ${templateId}`,
      ];
    }
    if (row.module !== key) {
      return [
        `modules.${key}.emails.${templateId}: email template ${templateId} belongs to module ${row.module}`,
      ];
    }
    return [];
  });
}

function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}

function logoProblems(logo: GatoLogo): string[] {
  const problems: string[] = [];
  if (!logo.src.startsWith("/") || logo.src.startsWith("//")) {
    problems.push(
      `branding.logo.src: must start with a single "/" (a file in public/): ${logo.src}`,
    );
  }
  if (logo.alt.trim() === "") {
    problems.push("branding.logo.alt: must not be blank");
  }
  for (const dimension of ["width", "height"] as const) {
    if (!isPositiveInteger(logo[dimension])) {
      problems.push(
        `branding.logo.${dimension}: must be a positive integer: ${logo[dimension]}`,
      );
    }
  }
  return problems;
}

const EMAIL_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const EMAIL_FOOTER_MAX_LENGTH = 300;

function emailLogoProblems(logo: GatoEmailLogo): string[] {
  const problems: string[] = [];
  if (!isHttpsUrlOrRootPath(logo.src)) {
    problems.push(
      `branding.email.logo.src: must be an https:// URL or start with a single "/": ${logo.src}`,
    );
  }
  if (logo.alt.trim() === "") {
    problems.push("branding.email.logo.alt: must not be blank");
  }
  for (const dimension of ["width", "height"] as const) {
    if (!isPositiveInteger(logo[dimension])) {
      problems.push(
        `branding.email.logo.${dimension}: must be a positive integer: ${logo[dimension]}`,
      );
    }
  }
  return problems;
}

function emailColorProblems(
  colors: Partial<Record<EmailColor, string>>,
): string[] {
  return Object.entries(colors)
    .filter(([, value]) => !EMAIL_COLOR_PATTERN.test(value))
    .map(
      ([name, value]) =>
        `branding.email.colors.${name}: must be a #rrggbb color: ${value}`,
    );
}

function emailFooterProblems(footer: PerLocale<string>): string[] {
  return Object.entries(footer).flatMap(([locale, text]) => {
    if (!isProjectLocale(locale)) {
      return [`branding.email.footer.${locale}: unknown locale: ${locale}`];
    }
    const problems: string[] = [];
    if (text.length > EMAIL_FOOTER_MAX_LENGTH) {
      problems.push(
        `branding.email.footer.${locale}: must be at most ${EMAIL_FOOTER_MAX_LENGTH} characters`,
      );
    }
    if (/[<>]/.test(text)) {
      problems.push(
        `branding.email.footer.${locale}: must be plain text without < or >`,
      );
    }
    return problems;
  });
}

function emailBrandingProblems(email: GatoEmailBranding): string[] {
  return [
    ...(email.logo === undefined ? [] : emailLogoProblems(email.logo)),
    ...emailColorProblems(email.colors ?? {}),
    ...emailFooterProblems(email.footer ?? {}),
  ];
}

export function brandingProblems(config: GatoConfig): string[] {
  const logo = config.branding?.logo;
  const email = config.branding?.email;
  return [
    ...(logo === undefined ? [] : logoProblems(logo)),
    ...(email === undefined ? [] : emailBrandingProblems(email)),
  ];
}

export function gatoBrandingOf(config: GatoConfig): GatoBranding {
  const problems = brandingProblems(config);
  if (problems.length > 0) {
    throw new GatoConfigError(problems);
  }
  return config.branding ?? {};
}

const LOG_SINKS_PROBLEM =
  "logging.sinks: log sinks live in src/features/<module>/log-sink.ts";

function redactKeyProblems(keys: readonly string[]): string[] {
  const firstWritten = new Map<string, string>();
  return keys.flatMap((key, index) => {
    if (key.trim() === "") {
      return [`logging.redactKeys[${index}]: must not be blank`];
    }
    const normalized = normalizeKey(key);
    const first = firstWritten.get(normalized);
    if (first === undefined) {
      firstWritten.set(normalized, key);
      return [];
    }
    return [`logging.redactKeys[${index}]: duplicates ${first}`];
  });
}

export function loggingProblems(config: GatoConfig): string[] {
  const logging = config.logging;
  if (logging === undefined) {
    return [];
  }
  return [
    ...redactKeyProblems(logging.redactKeys ?? []),
    ...(Object.hasOwn(logging, "sinks") ? [LOG_SINKS_PROBLEM] : []),
  ];
}

export function logRedactionKeysOf(config: GatoConfig): readonly string[] {
  return config.logging?.redactKeys ?? [];
}

function timezoneProblems(config: GatoConfig): string[] {
  const timezone = config.timezone;
  if (timezone === undefined || isIanaTimeZone(timezone)) {
    return [];
  }
  return [`timezone: not an IANA time zone: ${timezone}`];
}

function coreSlotsConfigProblems(moduleConfig: GatoModuleConfig): string[] {
  return Object.keys(moduleConfig)
    .filter((field) => field !== "slots")
    .map(
      (field) =>
        `modules.${CORE_SLOTS_CONFIG_KEY}.${field}: ${CORE_SLOTS_CONFIG_KEY} is reserved for core-hosted slots; only slots is allowed`,
    );
}

function reservedKeyProblems(modules: readonly ModuleDef[]): string[] {
  return modules
    .filter((moduleDef) => moduleDef.key === CORE_SLOTS_CONFIG_KEY)
    .map(
      () =>
        `modules.${CORE_SLOTS_CONFIG_KEY}: the key ${CORE_SLOTS_CONFIG_KEY} is reserved for core-hosted slots and cannot be a module key`,
    );
}

function isDisabled(config: GatoConfig, key: string): boolean {
  return config.modules?.[key]?.enabled === false;
}

function disabledRequirementProblems(
  modules: readonly ModuleDef[],
  config: GatoConfig,
): string[] {
  const disabledKeys = modules
    .map((moduleDef) => moduleDef.key)
    .filter((key) => isDisabled(config, key));
  return modules.flatMap(({ key, requires }) => {
    if (requires === undefined || disabledKeys.includes(key)) {
      return [];
    }
    return requires
      .filter((required) => disabledKeys.includes(required))
      .map(
        (required) =>
          `modules.${required}: ${key} needs this module; enable ${required} or disable ${key}`,
      );
  });
}

function requiredLabelLocales(label: PerLocale<string>): readonly string[] {
  const configuredLocales: readonly string[] = locales;
  const labelLocales = Object.keys(label);
  const fitsGeneratedLocales =
    labelLocales.length === generatedProjectLocales.length &&
    labelLocales.every((locale) => generatedProjectLocales.includes(locale));
  const hasOnlyGeneratedLocale = labelLocales.some(
    (locale) =>
      generatedProjectLocales.includes(locale) &&
      !configuredLocales.includes(locale),
  );
  return fitsGeneratedLocales || hasOnlyGeneratedLocale
    ? generatedProjectLocales
    : configuredLocales;
}

function localizedRolesProblems(
  modules: readonly ModuleDef[],
  config: GatoConfig,
): string[] {
  return Object.entries(config.organizationRoles ?? {}).flatMap(
    ([name, role]) =>
      organizationRolesProblems(
        { ...config, organizationRoles: { [name]: role } },
        modules,
        requiredLabelLocales(role.label),
      ),
  );
}

export function gatoConfigProblems(
  modules: readonly ModuleDef[],
  config: GatoConfig,
): string[] {
  const problems = Object.entries(config.modules ?? {}).flatMap(
    ([key, moduleConfig]) => {
      if (key === CORE_SLOTS_CONFIG_KEY) {
        return coreSlotsConfigProblems(moduleConfig);
      }
      const moduleDef = modules.find((candidate) => candidate.key === key);
      if (moduleDef === undefined) {
        return [`modules.${key}: unknown module: ${key}`];
      }
      return moduleProblems(moduleDef, moduleConfig, config);
    },
  );
  return [
    ...reservedKeyProblems(modules),
    ...problems,
    ...disabledRequirementProblems(modules, config),
    ...timezoneProblems(config),
    ...brandingProblems(config),
    ...loggingProblems(config),
    ...appProblems(modules, config),
    ...securityProblems(config),
    ...authProblems(config),
    ...roleCountProblems(config),
    ...localizedRolesProblems(modules, config),
    ...navGroupProblems(modules, config, requiredLabelLocales),
    ...permissionKeyProblems(modules),
  ];
}

function configuredNav(
  nav: readonly ModuleNavItem[],
  overrides: Record<string, GatoNavOverride>,
): ModuleNavItem[] {
  return nav.flatMap((item) => {
    const override = item.id === undefined ? undefined : overrides[item.id];
    if (override === undefined) {
      return [item];
    }
    if (override.hidden === true) {
      return [];
    }
    if (override.order === undefined) {
      return [item];
    }
    return [{ ...item, order: override.order }];
  });
}

function configuredPermissions(
  permissions: Record<string, ModulePermission>,
  overrides: Record<string, OrgRole[]>,
): Record<string, ModulePermission> {
  return Object.fromEntries(
    Object.entries(permissions).map(([key, permission]) => {
      const roles = Object.hasOwn(overrides, key) ? overrides[key] : undefined;
      return [
        key,
        roles === undefined
          ? permission
          : { ...permission, defaultRoles: [...roles] },
      ];
    }),
  );
}

function configuredModule<T extends ModuleDef>(
  moduleDef: T,
  moduleConfig: GatoModuleConfig | undefined,
): T {
  if (moduleConfig === undefined) {
    return moduleDef;
  }
  const withNav =
    moduleConfig.nav === undefined
      ? moduleDef
      : { ...moduleDef, nav: configuredNav(moduleDef.nav, moduleConfig.nav) };
  const withPermissions =
    moduleConfig.permissions === undefined || withNav.permissions === undefined
      ? withNav
      : {
          ...withNav,
          permissions: configuredPermissions(
            withNav.permissions,
            moduleConfig.permissions,
          ),
        };
  const access = moduleConfig.access;
  if (access === undefined) {
    return withPermissions;
  }
  return {
    ...withPermissions,
    roles: access.roles,
    adminOnly: access.adminOnly,
    multiOrgRoles: access.multiOrgRoles,
  };
}

export function applyGatoConfig<T extends ModuleDef>(
  modules: readonly T[],
  config: GatoConfig,
): T[] {
  const problems = gatoConfigProblems(modules, config);
  if (problems.length > 0) {
    throw new GatoConfigError(problems);
  }
  return modules
    .filter((moduleDef) => !isDisabled(config, moduleDef.key))
    .map((moduleDef) =>
      configuredModule(moduleDef, config.modules?.[moduleDef.key]),
    );
}

function runsWhileModuleDisabled(subscriber: unknown): boolean {
  return (
    typeof subscriber === "object" &&
    subscriber !== null &&
    "run" in subscriber &&
    "runsWhileModuleDisabled" in subscriber &&
    subscriber.runsWhileModuleDisabled === true
  );
}

function subscribersOfDisabledModule(
  value: unknown,
): Record<string, unknown[]> {
  const kept = Object.entries(value ?? {}).map(
    ([event, subscribers]): [string, unknown[]] => [
      event,
      [subscribers].flat().filter(runsWhileModuleDisabled),
    ],
  );
  return Object.fromEntries(
    kept.filter(([, subscribers]) => subscribers.length > 0),
  );
}

// WHY: the generated registry passes the entries of every kind through here. Only a subscriber can
// carry the flag, so a disabled module leaves nothing else behind.
export function enabledModuleEntries<E extends ModuleEntry<unknown>>(
  entries: readonly E[],
  config: GatoConfig,
): E[] {
  return entries.flatMap((entry) => {
    if (!isDisabled(config, entry.module)) {
      return [entry];
    }
    const value = subscribersOfDisabledModule(entry.value);
    return Object.keys(value).length > 0 ? [{ ...entry, value }] : [];
  });
}

// WHY: a single T fails to infer a union from entries of different value types, so the
// entry type is inferred instead; an explicit <T> still types the entries through the default.
export function enabledEntries<T, E extends ModuleEntry<T> = ModuleEntry<T>>(
  entries: readonly E[],
  config: GatoConfig,
): E["value"][] {
  return enabledModuleEntries(entries, config).map((entry) => entry.value);
}
