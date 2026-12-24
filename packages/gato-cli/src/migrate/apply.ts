import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { REGION_FILES } from "../generate/targets.js";
import {
  assertSupportedGatoFormat,
  SUPPORTED_BASE_FORMATS,
  SUPPORTED_GATO_FORMATS,
} from "../source/format.js";
import { contentHash } from "../assemble/hash.js";
import { gatoFileHashes } from "../doctor/files.js";
import { parseStateFile, validateProjectModules } from "../manifest/state.js";
import type { GatoState } from "../manifest/schema.js";
import { resolveDefaultLocale } from "../manifest/schema.js";
import {
  ANY_VERSION,
  declaredCliRange,
  migrateCliDependency,
} from "./cli-dependency.js";
import { migrateGitignore } from "./gitignore.js";
import { migrateEslintIgnores, migratePrettierIgnore } from "./ignore-lines.js";
import {
  findLegacyMentions,
  hasConflictMarker,
  isGatoOwned,
} from "./leftovers.js";
import type { OwnershipState } from "./leftovers.js";
import type { ProjectFile } from "./leftovers.js";
import { asRecord } from "./package-json.js";
import { migrateRegionMarkers } from "./regions.js";
import {
  LEGACY_STATE_PATH,
  resolveStateFiles,
  STATE_PATH,
} from "./resolve-state.js";
import type { StateFileSide } from "./resolve-state.js";
import { migratePackageScripts } from "./scripts.js";
import { migrateLegacyState } from "./state.js";
import type { MigratedState } from "./state.js";

const execFileAsync = promisify(execFile);
const PACKAGE_JSON = "package.json";
const GITIGNORE = ".gitignore";
const UNREADABLE_CODES = new Set<string | undefined>(["ENOENT", "EISDIR"]);
const LEFTOVERS_HEADER =
  "These files still mention the .wa/ layout; update them by hand:";
const LS_FILES_BUFFER = 64 * 1024 * 1024;

export const STATE_BACKUP_PATH = ".gato/state.json.bak";
export const FIRST_GATO_VERSION = "0.60.0";

export interface ProjectState {
  state: GatoState;
  legacyPresent: boolean;
  backupCurrent: boolean;
  steps: string[];
}

export interface MigrationOverlay {
  files: Map<string, Buffer>;
  steps: string[];
  cliDependencyRange: string | null;
}

async function readOptionalText(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (UNREADABLE_CODES.has((error as NodeJS.ErrnoException).code)) {
      return null;
    }
    throw error;
  }
}

async function isTracked(projectDir: string, path: string): Promise<boolean> {
  try {
    await execFileAsync("git", ["ls-files", "--error-unmatch", "--", path], {
      cwd: projectDir,
    });
    return true;
  } catch (error) {
    if ((error as { code?: unknown }).code === 1) {
      return false;
    }
    throw error;
  }
}

async function readSides(
  projectDir: string,
): Promise<{ legacy: StateFileSide; current: StateFileSide }> {
  const legacyContent = await readOptionalText(
    join(projectDir, LEGACY_STATE_PATH),
  );
  const currentContent = await readOptionalText(join(projectDir, STATE_PATH));
  const both = legacyContent !== null && currentContent !== null;
  return {
    legacy: {
      present: legacyContent !== null,
      tracked: both && (await isTracked(projectDir, LEGACY_STATE_PATH)),
      content: legacyContent,
    },
    current: {
      present: currentContent !== null,
      tracked: both && (await isTracked(projectDir, STATE_PATH)),
      content: currentContent,
    },
  };
}

function fromMigrated({
  gatoVersion,
  gatoRepo,
  gatoFormat,
  ...rest
}: MigratedState): GatoState {
  return {
    kitVersion: gatoVersion,
    kitRepo: gatoRepo,
    kitFormat: gatoFormat,
    ...rest,
    defaultLocale: rest.defaultLocale ?? resolveDefaultLocale(rest.locales),
  };
}

function parseCurrent(raw: string, supported: readonly number[]): GatoState {
  const state = parseStateFile(raw);
  assertSupportedGatoFormat(state.kitFormat, supported);
  return state;
}

function contentOf(side: StateFileSide): string {
  return side.content as string;
}

function migratedLegacy(legacy: StateFileSide): GatoState {
  return fromMigrated(migrateLegacyState(contentOf(legacy), LEGACY_STATE_PATH));
}

function assertNoBackup(projectDir: string): void {
  if (existsSync(join(projectDir, STATE_BACKUP_PATH))) {
    throw new Error(
      `${STATE_BACKUP_PATH} already exists; move it out of the project and run update again`,
    );
  }
}

const MOVE_STATE_STEP = `migrate: move ${LEGACY_STATE_PATH} to ${STATE_PATH}`;

export async function readProjectState(
  projectDir: string,
): Promise<ProjectState> {
  const { legacy, current } = await readSides(projectDir);
  const resolution = resolveStateFiles({ dir: projectDir, legacy, current });
  let result: ProjectState;
  if (resolution === "use-current") {
    result = {
      state: parseCurrent(contentOf(current), SUPPORTED_GATO_FORMATS),
      legacyPresent: false,
      backupCurrent: false,
      steps: [],
    };
  } else if (resolution === "drop-legacy") {
    result = {
      state: parseCurrent(contentOf(current), SUPPORTED_BASE_FORMATS),
      legacyPresent: true,
      backupCurrent: false,
      steps: [`migrate: remove ${LEGACY_STATE_PATH}; keep ${STATE_PATH}`],
    };
  } else if (resolution === "migrate") {
    result = {
      state: migratedLegacy(legacy),
      legacyPresent: true,
      backupCurrent: false,
      steps: [MOVE_STATE_STEP],
    };
  } else {
    assertNoBackup(projectDir);
    result = {
      state: migratedLegacy(legacy),
      legacyPresent: true,
      backupCurrent: true,
      steps: [
        MOVE_STATE_STEP,
        `migrate: move the untracked ${STATE_PATH} to ${STATE_BACKUP_PATH}; keep that backup`,
      ],
    };
  }
  validateProjectModules(result.state);
  return result;
}

function cliStep(range: string): string {
  return range === ANY_VERSION
    ? `migrate: add gato-cli to ${PACKAGE_JSON}`
    : `migrate: set gato-cli to ${range} in ${PACKAGE_JSON}`;
}

function migratePackageJson(
  raw: string,
  cliVersion: string | undefined,
): {
  content: string | null;
  steps: string[];
  cliDependencyRange: string | null;
} {
  const pkg = asRecord(JSON.parse(raw));
  if (pkg === null) {
    return { content: null, steps: [], cliDependencyRange: null };
  }
  const scripts = migratePackageScripts(pkg);
  const dependency =
    cliVersion === undefined
      ? { pkg: scripts.pkg, changed: false }
      : migrateCliDependency(scripts.pkg, cliVersion);
  const cliDependencyRange = dependency.changed
    ? declaredCliRange(dependency.pkg)
    : null;
  const steps = [
    ...(scripts.changed
      ? [`migrate: rename the wa scripts of ${PACKAGE_JSON} to gato`]
      : []),
    ...(cliDependencyRange === null ? [] : [cliStep(cliDependencyRange)]),
  ];
  return {
    content:
      steps.length > 0 ? `${JSON.stringify(dependency.pkg, null, 2)}\n` : null,
    steps,
    cliDependencyRange,
  };
}

const IGNORE_FILE_MIGRATIONS: readonly [string, (content: string) => string][] =
  [
    [".prettierignore", migratePrettierIgnore],
    ["eslint.config.mjs", migrateEslintIgnores],
  ];

export function migrateBaseFile(path: string, content: Buffer): Buffer {
  const text = content.toString("utf8");
  if (REGION_FILES.includes(path)) {
    return Buffer.from(migrateRegionMarkers(text));
  }
  if (path === GITIGNORE) {
    return Buffer.from(migrateGitignore(text));
  }
  if (path !== PACKAGE_JSON) {
    return content;
  }
  const pkg = asRecord(JSON.parse(text));
  const scripts = pkg === null ? null : migratePackageScripts(pkg);
  return scripts?.changed === true
    ? Buffer.from(`${JSON.stringify(scripts.pkg, null, 2)}\n`)
    : content;
}

export async function migrationOverlay(
  projectDir: string,
  cliVersion: string | undefined,
  state?: GatoState,
): Promise<MigrationOverlay> {
  const gatoHashes = state === undefined ? null : gatoFileHashes(state);
  const files = new Map<string, Buffer>();
  const steps: string[] = [];
  const change = (
    path: string,
    before: string,
    after: string,
    step: string,
  ) => {
    if (after !== before) {
      files.set(path, Buffer.from(after));
      steps.push(step);
    }
  };
  for (const path of new Set(REGION_FILES)) {
    const content = await readOptionalText(join(projectDir, path));
    if (content !== null) {
      change(
        path,
        content,
        migrateRegionMarkers(content),
        `migrate: rename the wa: region markers of ${path} to gato:`,
      );
    }
  }
  let cliDependencyRange: string | null = null;
  const packageJson = await readOptionalText(join(projectDir, PACKAGE_JSON));
  if (packageJson !== null) {
    const migrated = migratePackageJson(packageJson, cliVersion);
    if (migrated.content !== null) {
      files.set(PACKAGE_JSON, Buffer.from(migrated.content));
      steps.push(...migrated.steps);
    }
    cliDependencyRange = migrated.cliDependencyRange;
  }
  const gitignore = await readOptionalText(join(projectDir, GITIGNORE));
  if (gitignore !== null) {
    change(
      GITIGNORE,
      gitignore,
      migrateGitignore(gitignore),
      `migrate: replace the .gato/ line of ${GITIGNORE} with the .gato/ allowlist`,
    );
  }
  for (const [path, migrate] of IGNORE_FILE_MIGRATIONS) {
    const content = await readOptionalText(join(projectDir, path));
    if (content === null) {
      continue;
    }
    const projectOwns =
      state?.ejected[path] !== undefined ||
      contentHash(path, Buffer.from(content)) !== gatoHashes?.get(path);
    if (projectOwns) {
      change(
        path,
        content,
        migrate(content),
        `migrate: add src/devtools.generated.ts to the ignore lines of ${path}`,
      );
    }
  }
  return { files, steps, cliDependencyRange };
}

async function checkIgnore(projectDir: string, flag: string): Promise<string> {
  const { stdout } = await execFileAsync(
    "git",
    ["check-ignore", "--no-index", flag, STATE_PATH],
    { cwd: projectDir },
  );
  return stdout.trim();
}

export async function assertStateNotIgnored(projectDir: string): Promise<void> {
  try {
    await checkIgnore(projectDir, "-q");
  } catch (error) {
    if ((error as { code?: unknown }).code === 1) {
      return;
    }
    throw error;
  }
  throw new Error(
    `${STATE_PATH} is ignored by ${await checkIgnore(projectDir, "-v")}; remove that rule so git tracks the GatoJS state`,
  );
}

async function readOwnershipState(projectDir: string): Promise<OwnershipState> {
  const raw = await readOptionalText(join(projectDir, STATE_PATH));
  return raw === null ? {} : (JSON.parse(raw) as OwnershipState);
}

export async function leftoverLines(
  projectDir: string,
  except: readonly string[] = [],
): Promise<string[]> {
  const state = await readOwnershipState(projectDir);
  const { stdout } = await execFileAsync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: projectDir, maxBuffer: LS_FILES_BUFFER },
  );
  const files: ProjectFile[] = [];
  for (const path of new Set(stdout.split("\0"))) {
    const content =
      path === "" ? null : await readOptionalText(join(projectDir, path));
    if (
      content !== null &&
      !except.includes(path) &&
      !content.includes("\0") &&
      (hasConflictMarker(content) || !isGatoOwned(state, path))
    ) {
      files.push({ path, content });
    }
  }
  const paths = findLegacyMentions(files);
  return paths.length === 0
    ? []
    : [LEFTOVERS_HEADER, ...paths.map((path) => `  ${path}`)];
}

export function undoMigrationLine(
  createdFiles: string[],
  createdDirectories: string[],
): string | null {
  if (createdFiles.length === 0) {
    return null;
  }
  const directories =
    createdDirectories.length === 0
      ? ""
      : ` && rmdir ${createdDirectories.join(" ")}`;
  return `To undo the migration too: rm -f ${createdFiles.join(" ")}${directories}`;
}

export function legacyTargetMessage(version: string): string {
  return `GatoJS ${version} uses the .wa/ layout; update to ${FIRST_GATO_VERSION} or later`;
}
