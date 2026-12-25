import { locales } from "@/i18n/config";
import type { PerLocale } from "@/i18n/per-locale";
import { isProjectLocale } from "@/i18n/project-locales";
import { ORG_ROLES, type OrgRole } from "@/shared/lib/auth/roles";
import { isHttpsUrlOrRootPath } from "./config-urls";
import type { ModuleDef } from "./define-module";
import type { GatoConfig, GatoModuleAccess } from "./gato-config";

export interface GatoImage {
  src: string;
  width: number;
  height: number;
  alt?: string;
}

export interface GatoApp {
  name?: string;
  description?: string | PerLocale<string>;
  titleTemplate?: string;
  icons?: { icon?: GatoImage; apple?: GatoImage };
  openGraph?: { image?: GatoImage };
  homePath?: string;
}

export const DEFAULT_HOME_PATH = "/dashboard";

const NAME_MAX_LENGTH = 60;
const DESCRIPTION_MAX_LENGTH = 300;
const TITLE_PLACEHOLDER = "%s";
const ALL_ORG_ROLES: readonly OrgRole[] = Object.values(ORG_ROLES);
const FORBIDDEN_PATH_CHARACTERS = /[?#\\\p{Cc}]/u;

function nameProblems(name: string | undefined): string[] {
  if (name === undefined) {
    return [];
  }
  if (name.trim() === "") {
    return ["app.name: must not be blank"];
  }
  if (name.length > NAME_MAX_LENGTH) {
    return [`app.name: must be at most ${NAME_MAX_LENGTH} characters`];
  }
  return [];
}

function titleTemplateProblems(template: string | undefined): string[] {
  if (template === undefined) {
    return [];
  }
  const placeholders = template.split(TITLE_PLACEHOLDER).length - 1;
  if (placeholders === 1) {
    return [];
  }
  return [
    `app.titleTemplate: must contain "${TITLE_PLACEHOLDER}" exactly once`,
  ];
}

function descriptionTextProblems(path: string, text: string): string[] {
  if (text.length > DESCRIPTION_MAX_LENGTH) {
    return [`${path}: must be at most ${DESCRIPTION_MAX_LENGTH} characters`];
  }
  return [];
}

function descriptionProblems(description: GatoApp["description"]): string[] {
  if (description === undefined) {
    return [];
  }
  if (typeof description === "string") {
    return descriptionTextProblems("app.description", description);
  }
  return Object.entries(description).flatMap(([locale, text]) => {
    if (!isProjectLocale(locale)) {
      return [`app.description.${locale}: unknown locale: ${locale}`];
    }
    return descriptionTextProblems(`app.description.${locale}`, text);
  });
}

function imageProblems(path: string, image: GatoImage | undefined): string[] {
  if (image === undefined) {
    return [];
  }
  const problems: string[] = [];
  if (!isHttpsUrlOrRootPath(image.src)) {
    problems.push(
      `${path}.src: must be an https:// URL or start with a single "/": ${image.src}`,
    );
  }
  for (const dimension of ["width", "height"] as const) {
    const value = image[dimension];
    if (!Number.isInteger(value) || value <= 0) {
      problems.push(
        `${path}.${dimension}: must be a positive integer: ${value}`,
      );
    }
  }
  return problems;
}

function homePathSyntaxProblem(homePath: string): string | undefined {
  if (!homePath.startsWith("/") || homePath.startsWith("//")) {
    return `app.homePath: must start with a single "/": ${homePath}`;
  }
  if (FORBIDDEN_PATH_CHARACTERS.test(homePath)) {
    return `app.homePath: must be a path without "?", "#", "\\" or control characters: ${homePath}`;
  }
  const segments = homePath.split("/");
  if (segments.some((segment) => segment === "." || segment === "..")) {
    return `app.homePath: must not contain "." or ".." segments: ${homePath}`;
  }
  if (homePath.includes("%")) {
    return `app.homePath: must not contain percent-encoding: ${homePath}`;
  }
  if ((locales as readonly string[]).includes(segments[1])) {
    return `app.homePath: must not start with a locale segment: ${homePath}`;
  }
  return undefined;
}

function isModuleEnabled(config: GatoConfig, key: string): boolean {
  return config.modules?.[key]?.enabled !== false;
}

function effectiveAccess(
  moduleDef: ModuleDef,
  config: GatoConfig,
): GatoModuleAccess {
  return (
    config.modules?.[moduleDef.key]?.access ?? {
      roles: moduleDef.roles,
      adminOnly: moduleDef.adminOnly,
      multiOrgRoles: moduleDef.multiOrgRoles,
    }
  );
}

function listsEveryRole(roles: readonly OrgRole[] | undefined): boolean {
  return (
    roles === undefined || ALL_ORG_ROLES.every((role) => roles.includes(role))
  );
}

function isOpenToEveryMember(access: GatoModuleAccess): boolean {
  return (
    access.adminOnly !== true &&
    listsEveryRole(access.roles) &&
    listsEveryRole(access.multiOrgRoles)
  );
}

function homePathPageProblems(
  modules: readonly ModuleDef[],
  config: GatoConfig,
  homePath: string,
): string[] {
  const owner = modules.find(
    (moduleDef) =>
      isModuleEnabled(config, moduleDef.key) &&
      moduleDef.nav.some((item) => item.href === homePath),
  );
  if (owner === undefined) {
    return [`app.homePath: no enabled module has a page at ${homePath}`];
  }
  if (!isOpenToEveryMember(effectiveAccess(owner, config))) {
    return [`app.homePath: ${homePath} is restricted to some roles`];
  }
  return [];
}

function homePathProblems(
  modules: readonly ModuleDef[],
  config: GatoConfig,
): string[] {
  const homePath = config.app?.homePath;
  if (homePath === undefined) {
    if (isModuleEnabled(config, "dashboard")) {
      return [];
    }
    return [
      "app.homePath: modules.dashboard is disabled; set app.homePath to a page of an enabled module",
    ];
  }
  const syntaxProblem = homePathSyntaxProblem(homePath);
  if (syntaxProblem !== undefined) {
    return [syntaxProblem];
  }
  return homePathPageProblems(modules, config, homePath);
}

export function appProblems(
  modules: readonly ModuleDef[],
  config: GatoConfig,
): string[] {
  const app = config.app ?? {};
  return [
    ...nameProblems(app.name),
    ...descriptionProblems(app.description),
    ...titleTemplateProblems(app.titleTemplate),
    ...imageProblems("app.icons.icon", app.icons?.icon),
    ...imageProblems("app.icons.apple", app.icons?.apple),
    ...imageProblems("app.openGraph.image", app.openGraph?.image),
    ...homePathProblems(modules, config),
  ];
}
