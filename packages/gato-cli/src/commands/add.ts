import { applyLocaleFill } from "../locales/files.js";
import { planProjectFill } from "../locales/project-fill.js";
import { existsSync } from "node:fs";
import {
  lstat,
  mkdtemp,
  readFile,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { compareCodePoint } from "../compare.js";
import { copyFiles, readAssembledFile } from "../assemble/copy.js";
import {
  addDependencies,
  dependencyConflicts,
} from "../assemble/package-json.js";
import { moduleFiles, resolveModules } from "../assemble/resolve-modules.js";
import { assertCoreSatisfies } from "../manifest/core-range.js";
import { generate } from "../generate/index.js";
import { checkNavIcons } from "../generate/nav-icons.js";
import { assemblableFiles } from "../source/files.js";
import { readSourceConfig, type SourceConfig } from "../source/config.js";
import type { ProjectNames } from "../assemble/project-names.js";
import { readSourceManifests } from "../source/config.js";
import { resolveSource } from "../source/fetch.js";
import type { GatoState } from "../manifest/schema.js";
import { GATO_STATE_PATH, readState, writeState } from "../manifest/state.js";
import type { Runner } from "../process/runner.js";
import { readProjectEnv } from "../update/project-env.js";
import { missingRequiredVariables } from "../update/report.js";

export type AddOptions = {
  projectDir: string;
  modules: string[];
  kitDir: string;
  install: boolean;
  runner: Runner;
  log: (line: string) => void;
};

export function missingDirectories(
  projectDir: string,
  files: string[],
): string[] {
  const missing = new Set<string>();
  for (const file of files) {
    let directory = dirname(file);
    while (!existsSync(join(projectDir, directory))) {
      missing.add(directory);
      directory = dirname(directory);
    }
  }
  return [...missing].sort((a, b) => b.length - a.length);
}

const PACKAGE_JSON = "package.json";
const ABSENT_CODES = new Set<string | undefined>(["ENOENT", "ENOTDIR"]);

function isAbsent(error: unknown): boolean {
  return ABSENT_CODES.has((error as NodeJS.ErrnoException).code);
}

async function pathOccupied(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (isAbsent(error)) {
      return false;
    }
    throw error;
  }
}

async function readFileIfPresent(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isAbsent(error)) {
      return null;
    }
    throw error;
  }
}

async function removeModuleFile(path: string): Promise<void> {
  try {
    await rm(path);
  } catch (error) {
    if (!isAbsent(error)) {
      throw error;
    }
  }
}

async function restoreFile(path: string, original: string): Promise<void> {
  const current = await readFile(path, "utf8");
  if (current !== original) {
    await writeFile(path, original);
  }
}

type CleanupStep = { path: string; run: () => Promise<void> };

async function rollbackAdd(input: {
  projectDir: string;
  files: string[];
  createdDirectories: string[];
  originalPackageJson: string | null;
  originalKitState: string;
  log: (line: string) => void;
}): Promise<void> {
  const { projectDir, log } = input;
  const steps: CleanupStep[] = [
    ...input.files.map((file) => ({
      path: file,
      run: () => removeModuleFile(join(projectDir, file)),
    })),
    ...input.createdDirectories
      .filter((directory) => existsSync(join(projectDir, directory)))
      .map((directory) => ({
        path: directory,
        run: () => rmdir(join(projectDir, directory)),
      })),
    ...(input.originalPackageJson === null
      ? []
      : [
          {
            path: PACKAGE_JSON,
            run: () =>
              restoreFile(
                join(projectDir, PACKAGE_JSON),
                input.originalPackageJson ?? "",
              ),
          },
        ]),
    {
      path: GATO_STATE_PATH,
      run: () =>
        restoreFile(join(projectDir, GATO_STATE_PATH), input.originalKitState),
    },
  ];
  for (const step of steps) {
    try {
      await step.run();
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException;
      log(`Could not clean up: ${step.path} (${code ?? message})`);
    }
  }
}

const ENGLISH_MESSAGES =
  /^(?:src\/app\/messages|src\/features\/[^/]+\/i18n)\/en\.json$/;

async function englishSources(input: {
  kitDir: string;
  files: string[];
  config: SourceConfig;
  names: ProjectNames;
}): Promise<Map<string, string>> {
  const sources = new Map<string, string>();
  for (const file of input.files.filter((path) =>
    ENGLISH_MESSAGES.test(path),
  )) {
    const { content } = await readAssembledFile({ ...input, file });
    sources.set(file, content.toString("utf8"));
  }
  return sources;
}

function assertNotInProject(requested: string[], state: GatoState): void {
  const installed = requested.filter((name) =>
    Object.hasOwn(state.modules, name),
  );
  if (installed.length > 0) {
    throw new Error(
      installed.length === 1
        ? `Module ${installed[0]} is already installed`
        : `Modules ${installed.join(", ")} are already installed`,
    );
  }
  const projectModule = requested.find((name) =>
    Object.hasOwn(state.projectModules, name),
  );
  if (projectModule !== undefined) {
    throw new Error(
      `Module ${projectModule} is a project module; rename it or remove its projectModules entry`,
    );
  }
}

export async function add(options: AddOptions): Promise<{ added: string[] }> {
  const { projectDir, kitDir, runner, log } = options;
  const requested = [...new Set(options.modules)];
  const state = await readState(projectDir);
  assertNotInProject(requested, state);
  const config = await readSourceConfig(kitDir);
  const manifests = await readSourceManifests(kitDir);
  const toAdd = resolveModules(requested, manifests).filter(
    (manifest) => !Object.hasOwn(state.modules, manifest.name),
  );
  const coreVersion = (
    state.modules.core ?? toAdd.find((manifest) => manifest.name === "core")
  )?.version;
  if (coreVersion === undefined) {
    throw new Error("Core is not installed and is not part of this run");
  }
  assertCoreSatisfies(toAdd, coreVersion);
  const available = await assemblableFiles(kitDir, config);
  const filesByModule = toAdd.map((manifest) => ({
    manifest,
    files: moduleFiles(manifest, available),
  }));
  const candidates = [...new Set(filesByModule.flatMap(({ files }) => files))];
  const occupied = await Promise.all(
    candidates.map((file) => pathOccupied(join(projectDir, file))),
  );
  const collisions = candidates
    .filter((_, index) => occupied[index])
    .sort(compareCodePoint);
  if (collisions.length > 0) {
    throw new Error(
      `Files already exist; stopped without changes:\n${collisions
        .map((file) => `  ${file}`)
        .join("\n")}`,
    );
  }

  const names = {
    name: state.project.name,
    slug: state.project.slug,
    snake: state.project.slug.replaceAll("-", "_"),
  };
  const modules = { ...state.modules };
  const packageJsonPath = join(projectDir, PACKAGE_JSON);
  const originalPackageJson = await readFileIfPresent(packageJsonPath);
  const originalKitState = await readFile(
    join(projectDir, GATO_STATE_PATH),
    "utf8",
  );
  const plannedFiles = filesByModule.flatMap(({ files }) => files);
  const plannedFill = await planProjectFill(
    projectDir,
    {
      ...state,
      modules: {
        ...modules,
        ...Object.fromEntries(
          filesByModule.map(({ manifest, files }) => [
            manifest.name,
            { manifest, files },
          ]),
        ),
      },
    },
    await englishSources({ kitDir, files: plannedFiles, config, names }),
  );
  const createdDirectories = missingDirectories(projectDir, plannedFiles);
  await checkNavIcons(projectDir, state);
  try {
    let packageJson = originalPackageJson;
    for (const { manifest, files } of filesByModule) {
      const hashes = await copyFiles({
        kitDir,
        projectDir,
        files,
        config,
        names,
      });
      packageJson ??= await readFile(packageJsonPath, "utf8");
      modules[manifest.name] = {
        version: manifest.version,
        manifest,
        files: hashes,
      };
      for (const conflict of dependencyConflicts(packageJson, manifest)) {
        log(
          `Warning: ${conflict.name} (${conflict.section}) is ${conflict.project} in the project, module ${manifest.name} requires ${conflict.module}; keeping the project version`,
        );
      }
      packageJson = addDependencies(packageJson, manifest);
    }
    if (packageJson !== null) {
      await writeFile(packageJsonPath, packageJson);
    }
    await writeState(projectDir, { ...state, modules });
  } catch (error) {
    await rollbackAdd({
      projectDir,
      files: plannedFiles,
      createdDirectories,
      originalPackageJson,
      originalKitState,
      log,
    });
    throw error;
  }
  const filled = await applyLocaleFill(projectDir, plannedFill);
  filled.forEach((line) => log(line));
  const { notes } = await generate(projectDir);
  notes.forEach((note) => log(note));

  if (options.install) {
    try {
      await runner("npm", ["install"], projectDir);
    } catch {
      const subject = requested.length === 1 ? "Module" : "Modules";
      throw new Error(
        `${subject} added, but npm install failed. Run: npm install`,
      );
    }
  }
  log(`npx prisma migrate dev --name add-${requested.join("-")}`);
  const missingVariables = missingRequiredVariables({
    projectEnv: await readProjectEnv(projectDir),
    manifests: toAdd,
  });
  if (missingVariables.length > 0) {
    log(
      `Missing required variables: ${missingVariables.join(", ")}; set them in .env`,
    );
  }
  const added = toAdd.map((manifest) => manifest.name);
  for (const name of added) {
    if (existsSync(join(projectDir, "src", "features", name, "setup.ts"))) {
      log(
        `Existing organizations did not run ${name}'s setup: npm run setup:organizations -- --module ${name}`,
      );
    }
  }
  return { added };
}

export async function addFromSource(options: {
  projectDir: string;
  modules: string[];
  kitFlag: string | null;
  envSource: string | undefined;
  install: boolean;
  runner: Runner;
  log: (line: string) => void;
  tmpRoot: string;
}): Promise<{ added: string[] }> {
  const state = await readState(options.projectDir);
  const tmpDir = await mkdtemp(join(options.tmpRoot, "gato-add-"));
  try {
    const kitDir = await resolveSource({
      kitFlag: options.kitFlag,
      envSource: options.envSource,
      state,
      projectDir: options.projectDir,
      runner: options.runner,
      tmpDir,
    });
    return await add({
      projectDir: options.projectDir,
      modules: options.modules,
      kitDir,
      install: options.install,
      runner: options.runner,
      log: options.log,
    });
  } finally {
    await rm(tmpDir, { recursive: true });
  }
}
