import { compareCodePoint, compareModuleNames } from "../compare.js";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { assertSupportedKitFormat } from "../kit/kit-format.js";
import { kitStateSchema } from "./schema.js";
import type { KitState, ModuleManifest } from "./schema.js";

export const GATO_STATE_PATH = ".gato/state.json";
export const LEGACY_STATE_PATH = ".wa/kit.json";

export const LEGACY_LAYOUT_MESSAGE =
  "This project uses the .wa/ layout of GatoJS 0.59 or older. Migrate it: npx gato-cli@latest update <version>";

export function isLegacyLayout(projectDir: string): boolean {
  return (
    !existsSync(join(projectDir, GATO_STATE_PATH)) &&
    existsSync(join(projectDir, LEGACY_STATE_PATH))
  );
}

function fromGatoKeys(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) {
    return raw;
  }
  const { gatoVersion, gatoRepo, gatoFormat, ...rest } = raw as Record<
    string,
    unknown
  >;
  return {
    ...rest,
    kitVersion: gatoVersion,
    kitRepo: gatoRepo,
    kitFormat: gatoFormat,
  };
}

export function parseStateFile(raw: string): KitState {
  return kitStateSchema.parse(fromGatoKeys(JSON.parse(raw)));
}

export async function readKitState(projectDir: string): Promise<KitState> {
  let raw: string;
  try {
    raw = await readFile(join(projectDir, GATO_STATE_PATH), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      if (isLegacyLayout(projectDir)) {
        throw new Error(LEGACY_LAYOUT_MESSAGE);
      }
      throw new Error(
        `No ${GATO_STATE_PATH} in ${projectDir}; this is not a GatoJS project`,
      );
    }
    throw error;
  }
  const state = parseStateFile(raw);
  assertSupportedKitFormat(state.kitFormat);
  validateProjectModules(state);
  return state;
}

const RESERVED_MODULE_KEY = "app";

export function validateProjectModules(state: KitState): void {
  for (const [key, { manifest }] of Object.entries(state.projectModules)) {
    if (key === RESERVED_MODULE_KEY) {
      throw new Error(
        `projectModules.${key}: "${key}" is reserved for core-hosted slot config (modules.${key})`,
      );
    }
    if (manifest.name !== key) {
      throw new Error(
        `projectModules.${key}: name "${manifest.name}" does not match the key`,
      );
    }
    if (key in state.modules) {
      throw new Error(
        `Module ${key} is both a GatoJS module and a project module`,
      );
    }
    for (const required of manifest.requires) {
      if (!(required in state.modules) && !(required in state.projectModules)) {
        throw new Error(
          `Project module ${key} requires a module that is not installed: ${required}`,
        );
      }
    }
    if (
      !manifest.files.some((glob) => glob.startsWith(`src/features/${key}/`))
    ) {
      throw new Error(
        `Project module ${key}: files must cover src/features/${key}/**`,
      );
    }
  }
}

export async function writeKitState(
  projectDir: string,
  state: KitState,
): Promise<void> {
  const sortedModules = Object.fromEntries(
    Object.entries(state.modules).sort(([a], [b]) => compareCodePoint(a, b)),
  );
  const sortedProjectModules = Object.fromEntries(
    Object.entries(state.projectModules).sort(([a], [b]) =>
      compareCodePoint(a, b),
    ),
  );
  const sortedEjected = Object.fromEntries(
    Object.entries(state.ejected).sort(([a], [b]) => compareCodePoint(a, b)),
  );
  const target = join(projectDir, GATO_STATE_PATH);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(
    target,
    `${JSON.stringify(
      {
        gatoVersion: state.kitVersion,
        gatoRepo: state.kitRepo,
        gatoFormat: state.kitFormat,
        project: state.project,
        locales: state.locales,
        modules: sortedModules,
        projectModules: sortedProjectModules,
        ejected: sortedEjected,
      },
      null,
      2,
    )}\n`,
  );
}

export function installedModules(state: KitState): ModuleManifest[] {
  return Object.entries(state.modules)
    .sort(([a], [b]) => compareModuleNames(a, b))
    .map(([, entry]) => entry.manifest);
}

export function projectModuleManifests(state: KitState): ModuleManifest[] {
  return Object.entries(state.projectModules)
    .sort(([a], [b]) => compareCodePoint(a, b))
    .map(([, entry]) => entry.manifest);
}

export function registeredModules(state: KitState): ModuleManifest[] {
  return [...installedModules(state), ...projectModuleManifests(state)];
}
