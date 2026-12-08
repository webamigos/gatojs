import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  GATO_STATE_PATH,
  parseStateFile,
  writeState,
} from "../manifest/state.js";
import type { GatoState, ModuleManifest } from "../manifest/schema.js";
import { readSourceConfig, readSourceManifests } from "../source/config.js";
import type { SourceConfig } from "../source/config.js";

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
): Pick<GatoState, "projectModules" | "ejected"> {
  if (raw === null) {
    return { projectModules: {}, ejected: {} };
  }
  const { projectModules, ejected } = parseStateFile(raw);
  return { projectModules, ejected };
}

async function writeProjectState(
  dir: string,
  config: SourceConfig,
  manifests: ModuleManifest[],
): Promise<boolean> {
  const path = join(dir, GATO_STATE_PATH);
  const before = await readOptional(path);
  const { projectModules, ejected } = readExistingOwnState(before);
  await writeState(dir, {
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

export async function stateSync(dir: string): Promise<{ changed: boolean }> {
  const config = await readSourceConfig(dir);
  const manifests = await readSourceManifests(dir);
  return { changed: await writeProjectState(dir, config, manifests) };
}
