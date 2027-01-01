import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { applyModuleScripts } from "../assemble/package-json.js";
import { compareCodePoint } from "../compare.js";
import { LOCALE_CODE } from "../manifest/locale-code.js";
import { linkAgentSkills } from "../skills/links.js";
import type { SkillLinkReport } from "../skills/links.js";
import { notARelationMessage } from "../manifest/schema.js";
import { readState, registeredModules } from "../manifest/state.js";
import {
  EXTENSION_POINTS_MD,
  EXTENSION_POINTS_TS,
  readExtensionPoints,
  renderExtensionPointsMarkdown,
  renderExtensionPointsTs,
} from "./extension-points.js";
import {
  FLAGS_MODULE,
  LIST_EXPORT_MODULE,
  SHARE_LINKS_MODULE,
  renderLocales,
  renderMessagesType,
  renderRegistry,
} from "./registry.js";
import type { RegistryModule } from "./registry.js";
import { exportsValue, tokenize } from "./module-source.js";
import {
  checkNavIcons,
  GATO_CONFIG_FILE,
  renderNavIcons,
} from "./nav-icons.js";
import { listPublicFiles, renderPublicFiles } from "./public-files.js";
import { moduleRelationWrites } from "./module-relations.js";
import { registeredFeatures } from "./registered-features.js";
import { regionTargets, renderRegionTarget } from "./targets.js";
import {
  applyRootWorkflowPlan,
  planRootWorkflows,
  type RootWorkflowPlan,
} from "./root-workflows.js";
import {
  checkRepositoryPath,
  type RepositoryPathCheck,
} from "../manifest/repository-path.js";
import { execGit, type GitRunner } from "../process/git.js";

const DATA_REGISTRY = "src/modules.data.generated.ts";
const SERVER_ONLY_REGISTRY = "src/server-registry.generated.ts";
const SERVER_REGISTRY = "src/modules.generated.ts";
const CLIENT_REGISTRY = "src/modules.client.generated.ts";
const PACKAGE_JSON = "package.json";
const DEVTOOLS_FILE = "src/devtools.generated.ts";
const MCP_TOOLS_FILE = "src/mcp-tools.generated.ts";
const LOCALES_FILE = "src/i18n/locales.generated.ts";
const MESSAGES_TYPE_FILE = "src/i18n/messages.generated.ts";
const PUBLIC_FILES_FILE = "src/public-files.generated.ts";
const NAV_ICONS_FILE = "src/nav-icons.generated.ts";
const GATO_COMPONENTS_FILE = "src/gato.components.ts";
const GATO_MESSAGES_FILE = "src/gato.messages.ts";
const PROJECT_WEBHOOK_SCHEMAS_FILE = "webhook-schemas.project.json";
const EMPTY_JSON_OBJECT = "{}\n";
export const GENERATED_FILES: readonly string[] = [
  DATA_REGISTRY,
  SERVER_ONLY_REGISTRY,
  SERVER_REGISTRY,
  CLIENT_REGISTRY,
  DEVTOOLS_FILE,
  MCP_TOOLS_FILE,
  LOCALES_FILE,
  MESSAGES_TYPE_FILE,
  PUBLIC_FILES_FILE,
  NAV_ICONS_FILE,
  EXTENSION_POINTS_TS,
  EXTENSION_POINTS_MD,
];

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function readIfExists(path: string): Promise<string | null> {
  return readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") {
      return null;
    }
    throw error;
  });
}

async function messageLocales(
  projectDir: string,
  projectLocales: readonly string[],
): Promise<string[]> {
  const files = await readdir(join(projectDir, "src", "app", "messages")).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        return [];
      }
      throw error;
    },
  );
  const onDisk = files
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.slice(0, -".json".length))
    .filter((code) => LOCALE_CODE.test(code) && !projectLocales.includes(code))
    .sort(compareCodePoint);
  return [...projectLocales, ...onDisk];
}

async function detectAuth(
  base: string,
  name: string,
): Promise<Pick<RegistryModule, "hasAuth" | "hasAuthPlugins">> {
  const source = await readIfExists(join(base, "auth.ts"));
  if (source === null) {
    return { hasAuth: false, hasAuthPlugins: false };
  }
  const tokens = tokenize(source);
  const hasAuthPlugins = exportsValue(tokens, "authPlugins");
  if (hasAuthPlugins && exportsValue(tokens, "authPlugin")) {
    throw new Error(
      `src/features/${name}/auth.ts exports both authPlugin and authPlugins`,
    );
  }
  return { hasAuth: true, hasAuthPlugins };
}

async function exportsFrom(
  base: string,
  file: string,
  name: string,
): Promise<boolean> {
  const source = await readIfExists(join(base, file));
  return source !== null && exportsValue(tokenize(source), name);
}

async function unregisteredFileNotes(
  projectDir: string,
  features: readonly RegistryModule[],
): Promise<string[]> {
  const takesFlags = features.some(({ name }) => name === FLAGS_MODULE);
  const takesListExports = features.some(
    ({ name }) => name === LIST_EXPORT_MODULE,
  );
  const takesShareTargets = features.some(
    ({ name }) => name === SHARE_LINKS_MODULE,
  );
  const notes: string[] = [];
  for (const {
    name,
    hasWorkflows,
    hasFlags,
    hasListExports,
    hasShareTargets,
  } of features) {
    const workflows = `src/features/${name}/workflows.ts`;
    if (!hasWorkflows && (await exists(join(projectDir, workflows)))) {
      notes.push(
        `${workflows} is not registered: it does not export workflows. Write: export const workflows = defineWorkflows([...]), or rename the file if it registers no workflows.`,
      );
    }
    const flags = `src/features/${name}/flags.ts`;
    if (takesFlags && !hasFlags && (await exists(join(projectDir, flags)))) {
      notes.push(
        `${flags} is not registered: it does not export flags. Write: export const flags = [...] with the flags from defineFlag, or rename the file if it defines no flags.`,
      );
    }
    const listExports = `src/features/${name}/list-exports.ts`;
    if (
      takesListExports &&
      !hasListExports &&
      (await exists(join(projectDir, listExports)))
    ) {
      notes.push(
        `${listExports} is not registered: it does not export listExports. Write: export const listExports = [...] with the exports from defineListExport, or rename the file if it defines no exports.`,
      );
    }
    const shareTargets = `src/features/${name}/share-targets.ts`;
    if (
      takesShareTargets &&
      !hasShareTargets &&
      (await exists(join(projectDir, shareTargets)))
    ) {
      notes.push(
        `${shareTargets} is not registered: it does not export shareTargets. Write: export const shareTargets = [...] with the targets from defineShareTarget, or rename the file if it defines no targets.`,
      );
    }
  }
  return notes;
}

async function detectFeature(
  projectDir: string,
  name: string,
  version: string,
  configuredLocales: readonly string[],
): Promise<RegistryModule> {
  const base = join(projectDir, "src", "features", name);
  const locales: string[] = [];
  for (const locale of configuredLocales) {
    if (await exists(join(base, "i18n", `${locale}.json`))) {
      locales.push(locale);
    }
  }
  return {
    name,
    hasModuleTs: await exists(join(base, "module.ts")),
    hasEnv: await exists(join(base, "env.ts")),
    ...(await detectAuth(base, name)),
    hasAuthClient: await exists(join(base, "auth-client.ts")),
    hasAuditSink: await exists(join(base, "audit-sink.ts")),
    hasLogSink: await exists(join(base, "log-sink.ts")),
    hasEvents: await exists(join(base, "events.ts")),
    hasSubscribers: await exists(join(base, "subscribers.ts")),
    hasCommandHooks: await exists(join(base, "command-hooks.ts")),
    hasSlots: await exists(join(base, "slots.ts")),
    hasClientSlots: await exists(join(base, "client-slots.ts")),
    hasSetup: await exists(join(base, "setup.ts")),
    hasJobs: await exists(join(base, "jobs.ts")),
    hasJobRuntime: await exists(join(base, "job-runtime.ts")),
    hasDevtoolsTabs: await exists(join(base, "devtools.ts")),
    hasMcpTools: await exists(join(base, "mcp-tools.ts")),
    hasMailAttachments: await exists(join(base, "mail-attachments.ts")),
    hasMailTransport: await exists(join(base, "mail-transport.ts")),
    hasSignup: await exists(join(base, "signup.ts")),
    hasSignupServer: await exists(join(base, "signup.server.ts")),
    hasWorkflows: await exportsFrom(base, "workflows.ts", "workflows"),
    hasFlags: await exportsFrom(base, "flags.ts", "flags"),
    hasListExports: await exportsFrom(base, "list-exports.ts", "listExports"),
    hasShareTargets: await exportsFrom(
      base,
      "share-targets.ts",
      "shareTargets",
    ),
    version,
    hasComponents: await exists(join(base, "components.ts")),
    locales,
  };
}

async function declaredEnums(projectDir: string): Promise<Set<string>> {
  const schemaDir = join(projectDir, "prisma", "schema");
  const files = await readdir(schemaDir).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        return [];
      }
      throw error;
    },
  );
  const enums = new Set<string>();
  for (const file of files.filter((name) => name.endsWith(".prisma"))) {
    const content = await readFile(join(schemaDir, file), "utf8");
    for (const match of content.matchAll(/^[ \t]*enum[ \t]+(\w+)[ \t]*\{/gm)) {
      enums.add(match[1]);
    }
  }
  return enums;
}

function isEnumRelationLine(field: string, enums: Set<string>): boolean {
  return [...enums].some((name) =>
    new RegExp(`^\\s*\\w+[ \\t]+${name}(?:\\?|\\[\\])`).test(field),
  );
}

async function assertRelationsAreNotEnums(
  projectDir: string,
  manifests: {
    name: string;
    schemaRelations: { model: string; field: string }[];
  }[],
): Promise<void> {
  const enums = await declaredEnums(projectDir);
  for (const manifest of manifests) {
    for (const relation of manifest.schemaRelations) {
      if (isEnumRelationLine(relation.field, enums)) {
        throw new Error(notARelationMessage(manifest.name, relation));
      }
    }
  }
}

async function assertCoreMessageFiles(
  projectDir: string,
  locales: readonly string[],
): Promise<void> {
  const messagesDir = join(projectDir, "src", "app", "messages");
  if (!(await exists(join(messagesDir, "en.json")))) {
    return;
  }
  for (const locale of locales) {
    if (!(await exists(join(messagesDir, `${locale}.json`)))) {
      throw new Error(
        `Missing src/app/messages/${locale}.json: run npx gato locales fill ${locale}`,
      );
    }
  }
}

async function rootWorkflowsPlanOf(
  projectDir: string,
  check: RepositoryPathCheck | null,
  pendingContents: ReadonlyMap<string, string>,
): Promise<RootWorkflowPlan | string | null> {
  if (check === null) {
    return null;
  }
  if (check.kind !== "match") {
    return check.message;
  }
  return planRootWorkflows({
    projectDir,
    repositoryPath: check.repositoryPath,
    pendingContents,
  });
}

async function applyRootWorkflows(
  plan: RootWorkflowPlan | string | null,
): Promise<{ changed: string[]; notes: string[] }> {
  if (plan === null) {
    return { changed: [], notes: [] };
  }
  if (typeof plan === "string") {
    return { changed: [], notes: [plan] };
  }
  const { written, removed, skipped } = await applyRootWorkflowPlan(plan);
  return {
    changed: written,
    notes: [
      ...removed.map((path) => `Removed ${path}`),
      ...skipped.map((path) => `Skipped ${path}: not written by GatoJS`),
    ],
  };
}

export async function generate(
  projectDir: string,
  options: { runGit?: GitRunner } = {},
): Promise<{
  changed: string[];
  skillLinks: SkillLinkReport;
  notes: string[];
}> {
  const state = await readState(projectDir);
  const runGit = options.runGit ?? execGit;
  const rootCheck =
    state.repositoryPath === undefined
      ? null
      : await checkRepositoryPath({
          projectDir,
          repositoryPath: state.repositoryPath,
          runGit,
        });
  if (rootCheck?.kind === "mismatch") {
    throw new Error(rootCheck.message);
  }
  await assertCoreMessageFiles(projectDir, state.locales);
  const manifests = registeredModules(state);
  await assertRelationsAreNotEnums(projectDir, manifests);
  const loaderLocales = await messageLocales(projectDir, state.locales);
  const features: RegistryModule[] = [];
  for (const { name, version } of registeredFeatures(state)) {
    features.push(
      await detectFeature(projectDir, name, version, loaderLocales),
    );
  }
  const registry = renderRegistry(features, loaderLocales, {
    hasGatoConfig: await exists(join(projectDir, GATO_CONFIG_FILE)),
    hasGatoComponents: await exists(join(projectDir, GATO_COMPONENTS_FILE)),
    hasGatoMessages: await exists(join(projectDir, GATO_MESSAGES_FILE)),
  });
  const navIcons = await checkNavIcons(projectDir, state);
  const catalog = await readExtensionPoints(projectDir, features);

  const pending: { file: string; current: string | null; next: string }[] = [];
  for (const [file, next] of [
    [DATA_REGISTRY, registry.data],
    [SERVER_ONLY_REGISTRY, registry.serverRegistry],
    [SERVER_REGISTRY, registry.server],
    [CLIENT_REGISTRY, registry.client],
    [DEVTOOLS_FILE, registry.devtools],
    [MCP_TOOLS_FILE, registry.mcpTools],
    [LOCALES_FILE, renderLocales(state.locales, state.defaultLocale)],
    [MESSAGES_TYPE_FILE, renderMessagesType(features, loaderLocales)],
    [PUBLIC_FILES_FILE, renderPublicFiles(await listPublicFiles(projectDir))],
    [NAV_ICONS_FILE, renderNavIcons(navIcons.names)],
    [EXTENSION_POINTS_TS, renderExtensionPointsTs(catalog)],
    [EXTENSION_POINTS_MD, renderExtensionPointsMarkdown(catalog)],
  ] as const) {
    const current = await readIfExists(join(projectDir, file));
    pending.push({ file, current, next });
  }
  const packageJson = await readIfExists(join(projectDir, PACKAGE_JSON));
  if (packageJson !== null) {
    pending.push({
      file: PACKAGE_JSON,
      current: packageJson,
      next: applyModuleScripts(packageJson, manifests),
    });
  }
  for (const target of regionTargets) {
    const rendered = await renderRegionTarget(target, {
      modules: manifests,
      projectDir,
      project: state.project,
    });
    if (rendered) {
      pending.push(rendered);
    }
  }

  pending.push(...(await moduleRelationWrites(projectDir, manifests)));

  if (!(await exists(join(projectDir, PROJECT_WEBHOOK_SCHEMAS_FILE)))) {
    pending.push({
      file: PROJECT_WEBHOOK_SCHEMAS_FILE,
      current: null,
      next: EMPTY_JSON_OBJECT,
    });
  }

  const rootPlan = await rootWorkflowsPlanOf(
    projectDir,
    rootCheck,
    new Map(pending.map(({ file, next }) => [file, next])),
  );
  const changed = pending.filter((p) => p.current !== p.next);
  for (const { file, next } of changed) {
    const target = join(projectDir, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, next);
  }
  const skillLinks = await linkAgentSkills({
    projectDir,
    platform: process.platform,
  });
  const rootWorkflows = await applyRootWorkflows(rootPlan);
  return {
    changed: [...changed.map((p) => p.file), ...rootWorkflows.changed],
    skillLinks,
    notes: [
      ...navIcons.notes,
      ...(await unregisteredFileNotes(projectDir, features)),
      ...rootWorkflows.notes,
    ],
  };
}
