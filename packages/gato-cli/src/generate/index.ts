import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { applyModuleScripts } from "../assemble/package-json.js";
import { compareCodePoint } from "../compare.js";
import { linkAgentSkills } from "../skills/links.js";
import type { SkillLinkReport } from "../skills/links.js";
import { readState, registeredModules } from "../manifest/state.js";
import {
  EXTENSION_POINTS_MD,
  EXTENSION_POINTS_TS,
  readExtensionPoints,
  renderExtensionPointsMarkdown,
  renderExtensionPointsTs,
} from "./extension-points.js";
import { renderLocales, renderRegistry } from "./registry.js";
import type { RegistryModule } from "./registry.js";
import { regionTargets, renderRegionTarget } from "./targets.js";

const DATA_REGISTRY = "src/modules.data.generated.ts";
const SERVER_ONLY_REGISTRY = "src/server-registry.generated.ts";
const SERVER_REGISTRY = "src/modules.generated.ts";
const CLIENT_REGISTRY = "src/modules.client.generated.ts";
const PACKAGE_JSON = "package.json";
const DEVTOOLS_FILE = "src/devtools.generated.ts";
const LOCALES_FILE = "src/i18n/locales.generated.ts";
const GATO_CONFIG_FILE = "src/gato.config.ts";
const GATO_COMPONENTS_FILE = "src/gato.components.ts";
export const GENERATED_FILES: readonly string[] = [
  DATA_REGISTRY,
  SERVER_ONLY_REGISTRY,
  SERVER_REGISTRY,
  CLIENT_REGISTRY,
  DEVTOOLS_FILE,
  LOCALES_FILE,
  EXTENSION_POINTS_TS,
  EXTENSION_POINTS_MD,
];
const FEATURE_GLOB = /^src\/features\/([^/*]+)\//;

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

async function detectFeature(
  projectDir: string,
  name: string,
  version: string,
  configuredLocales: string[],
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
    hasAuth: await exists(join(base, "auth.ts")),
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
    hasMailAttachments: await exists(join(base, "mail-attachments.ts")),
    version,
    hasComponents: await exists(join(base, "components.ts")),
    locales,
  };
}

async function featureEntries(
  projectDir: string,
  manifests: { files: string[]; version: string }[],
  configuredLocales: string[],
): Promise<RegistryModule[]> {
  const seen = new Set<string>();
  const entries: RegistryModule[] = [];
  for (const { files: globs, version } of manifests) {
    const names = [
      ...new Set(
        globs
          .map((glob) => FEATURE_GLOB.exec(glob)?.[1])
          .filter((n): n is string => !!n),
      ),
    ].sort(compareCodePoint);
    for (const name of names) {
      if (seen.has(name)) {
        continue;
      }
      seen.add(name);
      const entry = await detectFeature(
        projectDir,
        name,
        version,
        configuredLocales,
      );
      entries.push(entry);
    }
  }
  return entries;
}

export async function generate(
  projectDir: string,
): Promise<{ changed: string[]; skillLinks: SkillLinkReport }> {
  const state = await readState(projectDir);
  const manifests = registeredModules(state);
  const features = await featureEntries(projectDir, manifests, state.locales);
  const registry = renderRegistry(features, state.locales, {
    hasGatoConfig: await exists(join(projectDir, GATO_CONFIG_FILE)),
    hasGatoComponents: await exists(join(projectDir, GATO_COMPONENTS_FILE)),
  });
  const catalog = await readExtensionPoints(projectDir, features);

  const pending: { file: string; current: string | null; next: string }[] = [];
  for (const [file, next] of [
    [DATA_REGISTRY, registry.data],
    [SERVER_ONLY_REGISTRY, registry.serverRegistry],
    [SERVER_REGISTRY, registry.server],
    [CLIENT_REGISTRY, registry.client],
    [DEVTOOLS_FILE, registry.devtools],
    [LOCALES_FILE, renderLocales(state.locales)],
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
  return { changed: changed.map((p) => p.file), skillLinks };
}
