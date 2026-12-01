import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { writeKitState } from "../manifest/kit-state.js";
import { kitStateSchema } from "../manifest/schema.js";
import type { KitState, ModuleManifest } from "../manifest/schema.js";
import { readSourceConfig, readSourceManifests } from "../source/config.js";
import type { SourceConfig } from "../source/config.js";

const STATE_PATH = ".wa/kit.json";
const GATO_CONFIG_PATH = "gato/gato.json";
const STUB_CONFIG_PATH = "kit/kit.json";
const STUB_MODULES_DIR = "kit/modules";

async function readOptional(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

function readExistingOwnState(
  raw: string | null,
): Pick<KitState, "projectModules" | "ejected"> {
  if (raw === null) {
    return { projectModules: {}, ejected: {} };
  }
  const { projectModules, ejected } = kitStateSchema.parse(JSON.parse(raw));
  return { projectModules, ejected };
}

async function writeProjectState(
  dir: string,
  config: SourceConfig,
  manifests: ModuleManifest[],
): Promise<boolean> {
  const path = join(dir, STATE_PATH);
  const before = await readOptional(path);
  const { projectModules, ejected } = readExistingOwnState(before);
  await writeKitState(dir, {
    kitVersion: config.version,
    kitRepo: config.repo,
    kitFormat: config.gatoFormat,
    project: {
      name: config.placeholders.projectName,
      slug: config.placeholders.projectSlug,
    },
    locales: ["pl", "en"],
    modules: Object.fromEntries(
      manifests.map((manifest) => [
        manifest.name,
        { version: manifest.version, manifest, files: {} },
      ]),
    ),
    projectModules,
    ejected,
  });
  return before !== (await readOptional(path));
}

function toJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

async function writeIfDifferent(
  path: string,
  content: string,
): Promise<boolean> {
  if ((await readOptional(path)) === content) {
    return false;
  }
  await writeFile(path, content);
  return true;
}

function stubConfig(config: SourceConfig): string {
  return toJson({
    version: config.version,
    repo: config.repo,
    kitFormat: config.gatoFormat,
    kitOnly: ["**"],
    placeholders: config.placeholders,
    placeholderFiles: [],
    generatedFiles: [],
    managedFiles: [],
  });
}

function stubManifest(manifest: ModuleManifest): string {
  return toJson({
    name: manifest.name,
    version: manifest.version,
    description: manifest.description,
    requires: manifest.requires,
  });
}

async function writeStubs(
  dir: string,
  config: SourceConfig,
  manifests: ModuleManifest[],
): Promise<boolean> {
  const modulesDir = join(dir, STUB_MODULES_DIR);
  await mkdir(modulesDir, { recursive: true });
  const changes = [
    await writeIfDifferent(join(dir, STUB_CONFIG_PATH), stubConfig(config)),
  ];
  const wanted = new Set(manifests.map(({ name }) => `${name}.json`));
  for (const fileName of await readdir(modulesDir)) {
    if (fileName.endsWith(".json") && !wanted.has(fileName)) {
      await rm(join(modulesDir, fileName));
      changes.push(true);
    }
  }
  for (const manifest of manifests) {
    changes.push(
      await writeIfDifferent(
        join(modulesDir, `${manifest.name}.json`),
        stubManifest(manifest),
      ),
    );
  }
  return changes.includes(true);
}

export async function stateSync(dir: string): Promise<{ changed: boolean }> {
  const config = await readSourceConfig(dir);
  const manifests = await readSourceManifests(dir);
  const stateChanged = await writeProjectState(dir, config, manifests);
  if (!existsSync(join(dir, GATO_CONFIG_PATH))) {
    return { changed: stateChanged };
  }
  const stubsChanged = await writeStubs(dir, config, manifests);
  return { changed: stateChanged || stubsChanged };
}
