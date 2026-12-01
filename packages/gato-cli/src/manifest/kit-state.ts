import { compareCodePoint, compareModuleNames } from "../compare.js";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { assertSupportedKitFormat } from "../kit/kit-format.js";
import { kitStateSchema } from "./schema.js";
import type { KitState, ModuleManifest } from "./schema.js";

export const KIT_STATE_PATH = ".wa/kit.json";
export const GATO_STATE_PATH = ".gato/state.json";

export type ProjectLayout = "gato" | "wa";

export function projectLayout(projectDir: string): ProjectLayout {
  return existsSync(join(projectDir, GATO_STATE_PATH)) ? "gato" : "wa";
}

export function stateFilePath(layout: ProjectLayout): string {
  return layout === "gato" ? GATO_STATE_PATH : KIT_STATE_PATH;
}

export function kitStatePath(projectDir: string): string {
  return stateFilePath(projectLayout(projectDir));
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

export function parseStateFile(raw: string, layout: ProjectLayout): KitState {
  const json: unknown = JSON.parse(raw);
  return kitStateSchema.parse(layout === "gato" ? fromGatoKeys(json) : json);
}

export async function readKitState(projectDir: string): Promise<KitState> {
  const layout = projectLayout(projectDir);
  const path = stateFilePath(layout);
  let raw: string;
  try {
    raw = await readFile(join(projectDir, path), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(
        `No ${path} in ${projectDir} — this is not a GatoJS project`,
      );
    }
    throw error;
  }
  const state = parseStateFile(raw, layout);
  assertSupportedKitFormat(state.kitFormat);
  validateProjectModules(state);
  return state;
}

const RESERVED_MODULE_KEY = "app";

function validateProjectModules(state: KitState): void {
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
        `Module ${key} is both a kit module and a project module`,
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
  layout: ProjectLayout = projectLayout(projectDir),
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
  const target = join(projectDir, stateFilePath(layout));
  const header =
    layout === "gato"
      ? {
          gatoVersion: state.kitVersion,
          gatoRepo: state.kitRepo,
          gatoFormat: state.kitFormat,
        }
      : {
          kitVersion: state.kitVersion,
          kitRepo: state.kitRepo,
          kitFormat: state.kitFormat,
        };
  await mkdir(dirname(target), { recursive: true });
  await writeFile(
    target,
    `${JSON.stringify(
      {
        ...header,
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
