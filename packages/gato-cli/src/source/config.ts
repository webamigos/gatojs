import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { z } from "zod";
import { compareModuleNames } from "../compare.js";
import { moduleManifestSchema } from "../manifest/schema.js";
import type { ModuleManifest } from "../manifest/schema.js";

const placeholdersSchema = z.object({
  projectName: z.string(),
  projectSlug: z.string(),
  projectSnake: z.string(),
});

export const sourceConfigSchema = z.object({
  version: z.string().min(1),
  repo: z.string().min(1),
  gatoFormat: z.number().int().positive(),
  gatoOnly: z.array(z.string()),
  placeholders: placeholdersSchema,
  placeholderFiles: z.array(z.string()),
  generatedFiles: z.array(z.string()),
  managedFiles: z.array(z.string()),
  seedFiles: z.array(z.string()).default([]),
});

export type SourceConfig = z.infer<typeof sourceConfigSchema>;

export const legacyKitConfigSchema = z.object({
  version: z.string().min(1),
  repo: z.string().min(1),
  kitFormat: z.number().int().positive().default(1),
  kitOnly: z.array(z.string()),
  placeholders: z.object({
    projectName: z.string(),
    projectSlug: z.string(),
    projectSnake: z.string(),
  }),
  placeholderFiles: z.array(z.string()),
  generatedFiles: z.array(z.string()),
  managedFiles: z.array(z.string()),
  seedFiles: z.array(z.string()).default([]),
});

const GATO_CONFIG_PATH = "gato/gato.json";
const GATO_MODULES_DIR = "gato/modules";
const LEGACY_CONFIG_PATH = "kit/kit.json";
const LEGACY_MODULES_DIR = "kit/modules";
const FIRST_GATO_FORMAT = 13;

type SourceLayout = "gato" | "legacy";

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

function notACheckout(dir: string): Error {
  return new Error(
    `No ${GATO_CONFIG_PATH} in ${dir}; this is not a GatoJS checkout`,
  );
}

async function readOptional(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw error;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isMissing(error)) {
      return false;
    }
    throw error;
  }
}

export async function readSourceConfig(dir: string): Promise<SourceConfig> {
  const raw = await readOptional(join(dir, GATO_CONFIG_PATH));
  if (raw !== null) {
    return sourceConfigSchema.parse(JSON.parse(raw));
  }
  const legacyRaw = await readOptional(join(dir, LEGACY_CONFIG_PATH));
  if (legacyRaw === null) {
    throw notACheckout(dir);
  }
  const { kitFormat, kitOnly, ...rest } = legacyKitConfigSchema.parse(
    JSON.parse(legacyRaw),
  );
  if (kitFormat >= FIRST_GATO_FORMAT) {
    throw new Error(
      `${LEGACY_CONFIG_PATH} in ${dir} is a compatibility stub (format ${kitFormat}); this checkout has no ${GATO_CONFIG_PATH}`,
    );
  }
  return { ...rest, gatoFormat: kitFormat, gatoOnly: kitOnly };
}

async function sourceLayout(dir: string): Promise<SourceLayout> {
  if (await exists(join(dir, GATO_CONFIG_PATH))) {
    return "gato";
  }
  if (await exists(join(dir, LEGACY_CONFIG_PATH))) {
    return "legacy";
  }
  throw notACheckout(dir);
}

export async function readSourceManifests(
  dir: string,
): Promise<ModuleManifest[]> {
  const relativeModulesDir =
    (await sourceLayout(dir)) === "gato"
      ? GATO_MODULES_DIR
      : LEGACY_MODULES_DIR;
  const modulesDir = join(dir, relativeModulesDir);
  const entries = (await readdir(modulesDir))
    .filter((fileName) => fileName.endsWith(".json"))
    .map((fileName) => ({ fileName, name: basename(fileName, ".json") }))
    .sort((a, b) => compareModuleNames(a.name, b.name));
  const manifests: ModuleManifest[] = [];
  for (const { fileName, name } of entries) {
    const manifest = moduleManifestSchema.parse(
      JSON.parse(await readFile(join(modulesDir, fileName), "utf8")),
    );
    if (manifest.name !== name) {
      throw new Error(
        `${relativeModulesDir}/${fileName}: name "${manifest.name}" does not match the file name`,
      );
    }
    manifests.push(manifest);
  }
  return manifests;
}
