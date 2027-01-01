import { applyLocaleFill, type PlannedWrite } from "../locales/files.js";
import {
  filledReport,
  planProjectFill,
  previewReport,
} from "../locales/project-fill.js";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  rmdir,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import type { UpdateArgs } from "../args.js";
import { fileHash } from "../assemble/hash.js";
import { readSourceConfig, readSourceManifests } from "../source/config.js";
import { assertSupportedGatoFormat } from "../source/format.js";
import {
  assertStateNotIgnored,
  legacyTargetMessage,
  leftoverLines,
  migrateBaseFile,
  migrationOverlay,
  PACKAGE_JSON,
  readProjectState,
  STATE_BACKUP_PATH,
  undoMigrationLine,
} from "../migrate/apply.js";
import {
  addCliDependency,
  cliRangeFor,
  removeCliDependency,
  restoreCliDependency,
} from "../migrate/cli-dependency.js";
import {
  cloneSourceCheckout,
  cloneSourceVersion,
  sourceLocation,
} from "../source/fetch.js";
import { readLatestVersion } from "../source/latest.js";
import { moduleFiles } from "../assemble/resolve-modules.js";
import { compareCodePoint } from "../compare.js";
import { GENERATED_FILES, generate } from "../generate/index.js";
import { schemaFiles } from "../generate/module-relations.js";
import { REGION_FILES } from "../generate/targets.js";
import {
  GATO_STATE_PATH,
  LEGACY_STATE_PATH,
  writeState,
} from "../manifest/state.js";
import type { GatoState, ModuleManifest } from "../manifest/schema.js";
import type { Runner } from "../process/runner.js";
import {
  breakingChangeLines,
  readBreakingChanges,
  releaseNotesLines,
} from "../update/breaking-changes.js";
import { duplicateScripts } from "../update/duplicate-scripts.js";
import { installingLines, newRequiredModules } from "../update/new-modules.js";
import { planUpdate } from "../update/plan.js";
import type { PlannedFile, PlanInput, UpdatePlan } from "../update/plan.js";
import {
  movedVariableHints,
  planReport,
  successHints,
} from "../update/report.js";
import { readProjectEnv } from "../update/project-env.js";
import { readSourceSnapshot } from "../update/snapshot.js";
import type { KitFile, SourceSnapshot } from "../update/snapshot.js";
import { assertCoreSatisfies } from "../manifest/core-range.js";
import { updateSummary } from "../update/summary.js";
import { compareVersions, LATEST } from "../update/version.js";
import { missingDirectories } from "./add.js";
import { insideProject, lstatIfExists, removeEmptyParents } from "./remove.js";

export type UpdateOptions = {
  projectDir: string;
  version: string;
  baseKitDir: string;
  targetKitDir: string;
  dryRun: boolean;
  install: boolean;
  cliVersion?: string;
  runner: Runner;
  log: (line: string) => void;
};

const execFileAsync = promisify(execFile);
const UNDO_HINT =
  "Check git status; to undo everything: git restore . && git clean -fd";
const PERMISSION_BITS = 0o777;
const MANAGED = "managed";
const FIRST_GATO_FORMAT = 13;
const GATO_DIR = ".gato";
const ALL_TESTS_HINT =
  "Run npm run test:all once: it also runs the tests of GatoJS and can take 20 minutes";
const TRANSLATE_HINT =
  'Translate the texts listed under "Texts to translate"; leave an "old English" text that is already right in that language';
const UNDO_LINE = "To undo the whole update: git restore . && git clean -fd";

export function checkVersions(
  current: string,
  target: string,
): "same" | "newer" {
  const order = compareVersions(target, current);
  if (order < 0) {
    throw new Error(
      `Project has GatoJS ${current}, newer than ${target}; update does not downgrade`,
    );
  }
  return order === 0 ? "same" : "newer";
}

export async function assertCleanTree(projectDir: string): Promise<void> {
  let status: string;
  try {
    ({ stdout: status } = await execFileAsync(
      "git",
      ["status", "--porcelain"],
      {
        cwd: projectDir,
      },
    ));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error("git command not found; install git to run update", {
        cause: error,
      });
    }
    throw new Error(
      `${projectDir} is not a git repository; update needs git so changes can be undone`,
      { cause: error },
    );
  }
  if (status !== "") {
    throw new Error(
      "Uncommitted changes in the project; commit or stash them before updating",
    );
  }
}

async function readIfExists(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

async function writableInsideProject(
  projectDir: string,
  file: string,
): Promise<string> {
  const absolute = await insideProject(projectDir, file);
  let current = projectDir;
  for (const segment of relative(projectDir, absolute).split(sep)) {
    current = join(current, segment);
    if ((await lstatIfExists(current))?.isSymbolicLink()) {
      throw new Error(`Symbolic link on a write path: ${file}`);
    }
  }
  return absolute;
}

export type Original = { path: string; content: Buffer; mode: number };
type Write = { file: PlannedFile; absolute: string };

export async function rememberOriginal(
  absolute: string,
): Promise<Original | null> {
  const content = await readIfExists(absolute);
  if (!content) {
    return null;
  }
  const mode = (await stat(absolute)).mode & PERMISSION_BITS;
  return { path: absolute, content, mode };
}

async function applyWrite(
  projectDir: string,
  { file, absolute }: Write,
): Promise<void> {
  if (file.action === "removed") {
    await rm(absolute);
    await removeEmptyParents(projectDir, absolute);
    return;
  }
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, file.content as Buffer);
  await chmod(absolute, file.mode as number);
}

export async function restoreOriginal(original: Original): Promise<void> {
  const current = await readIfExists(original.path);
  if (!current?.equals(original.content)) {
    // WHY: aktualizacja mogła zostawić plik tylko do odczytu; po usunięciu writeFile tworzy go od nowa
    await rm(original.path, { force: true });
    await mkdir(dirname(original.path), { recursive: true });
    await writeFile(original.path, original.content);
  }
  await chmod(original.path, original.mode);
}

function restoreStep(
  path: string,
  absolute: string,
  originals: Map<string, Original>,
): { path: string; run: () => Promise<void> } {
  const original = originals.get(absolute);
  return {
    path,
    run: () =>
      original ? restoreOriginal(original) : rm(absolute, { force: true }),
  };
}

async function rollbackUpdate(input: {
  projectDir: string;
  writes: Write[];
  originals: Map<string, Original>;
  createdDirectories: string[];
  log: (line: string) => void;
}): Promise<void> {
  const { projectDir, originals } = input;
  const steps = [
    ...input.writes.map(({ file, absolute }) =>
      restoreStep(file.path, absolute, originals),
    ),
    restoreStep(GATO_STATE_PATH, join(projectDir, GATO_STATE_PATH), originals),
    ...input.createdDirectories.map((directory) => ({
      path: directory,
      run: async () => {
        if (existsSync(join(projectDir, directory))) {
          await rmdir(join(projectDir, directory));
        }
      },
    })),
  ];
  for (const step of steps) {
    try {
      await step.run();
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException;
      input.log(`Could not clean up: ${step.path} (${code ?? message})`);
    }
  }
}

function ejectedFilesManagedIn(
  target: SourceSnapshot,
  state: GatoState,
): string[] {
  return Object.keys(state.ejected).filter((path) =>
    target.config.managedFiles.includes(path),
  );
}

function nextState(
  state: GatoState,
  target: SourceSnapshot,
  undecided: Set<string>,
): GatoState {
  const returned = ejectedFilesManagedIn(target, state);
  const paths = [...target.files.keys()];
  const modules = Object.fromEntries(
    target.manifests.map((manifest) => {
      const managed = Object.entries(
        state.modules[manifest.name]?.files ?? {},
      ).filter(
        ([path, hash]) =>
          hash === MANAGED && target.config.managedFiles.includes(path),
      );
      const files = Object.fromEntries([
        ...managed,
        ...moduleFiles(manifest, paths)
          .filter((path) => !undecided.has(path))
          .map((path) => [
            path,
            fileHash(
              path,
              (target.files.get(path) as { content: Buffer }).content,
              target.config,
            ),
          ]),
      ]);
      return [manifest.name, { version: manifest.version, manifest, files }];
    }),
  );
  return {
    ...state,
    kitVersion: target.version,
    kitFormat: target.config.gatoFormat,
    modules,
    ejected: Object.fromEntries(
      Object.entries(state.ejected).filter(
        ([path]) => !returned.includes(path),
      ),
    ),
  };
}

async function writeUpdate(input: {
  projectDir: string;
  writes: Write[];
  afterState: Write[];
  state: GatoState;
  migrating: boolean;
  log: (line: string) => void;
}): Promise<{ createdFiles: string[]; createdDirectories: string[] }> {
  const { projectDir } = input;
  const writes = [...input.writes, ...input.afterState];
  const stateFile = join(projectDir, GATO_STATE_PATH);
  const originals = new Map<string, Original>();
  for (const absolute of [
    ...writes.map((write) => write.absolute),
    stateFile,
  ]) {
    const original = await rememberOriginal(absolute);
    if (original) {
      originals.set(absolute, original);
    }
  }
  const createdDirectories = missingDirectories(projectDir, [
    ...writes.map(({ file }) => file.path),
    GATO_STATE_PATH,
  ]);
  try {
    for (const write of input.writes) {
      await applyWrite(projectDir, write);
    }
    await writeState(projectDir, input.state);
    if (input.migrating) {
      await assertStateNotIgnored(projectDir);
    }
    for (const write of input.afterState) {
      await applyWrite(projectDir, write);
    }
  } catch (error) {
    await rollbackUpdate({
      projectDir,
      writes,
      originals,
      createdDirectories,
      log: input.log,
    });
    throw new Error(`${(error as Error).message}\n${UNDO_HINT}`, {
      cause: error,
    });
  }
  const createdFiles = [
    stateFile,
    ...input.writes
      .filter(({ file }) => file.action !== "removed")
      .map(({ absolute }) => absolute),
  ]
    .filter((absolute) => !originals.has(absolute))
    .map((absolute) => relative(projectDir, absolute).split(sep).join("/"));
  return { createdFiles, createdDirectories };
}

function inGatoLayout(base: SourceSnapshot): SourceSnapshot {
  if (base.config.gatoFormat >= FIRST_GATO_FORMAT) {
    return base;
  }
  const files = new Map(
    [...base.files].map(([path, file]) => [
      path,
      { ...file, content: migrateBaseFile(path, file.content) },
    ]),
  );
  return { ...base, files };
}

function onlyPackageJson(snapshot: SourceSnapshot): SourceSnapshot {
  const file = snapshot.files.get(PACKAGE_JSON);
  return {
    ...snapshot,
    files: new Map(file === undefined ? [] : [[PACKAGE_JSON, file]]),
  };
}

function scriptsToChoose(plan: UpdatePlan): string[] {
  const content = plan.files.find(({ path }) => path === PACKAGE_JSON)?.content;
  return content ? duplicateScripts(content.toString("utf8")) : [];
}

function withConflictInPackageJson(plan: UpdatePlan): UpdatePlan {
  return {
    ...plan,
    files: plan.files.map((file) =>
      file.path === PACKAGE_JSON ? { ...file, action: "conflict" } : file,
    ),
  };
}

// WHY: git reports a conflict when the target changes a line next to the project's gato-cli entry,
// so a conflicted package.json is merged once more without the entry, which then returns.
async function planKeepingCli(input: PlanInput): Promise<UpdatePlan> {
  const plan = await planUpdate(input);
  const conflicted = plan.files.some(
    ({ path, action }) => path === PACKAGE_JSON && action === "conflict",
  );
  const project = conflicted ? await input.readProject(PACKAGE_JSON) : null;
  const withoutCli =
    project === null ? null : removeCliDependency(project.toString("utf8"));
  if (project === null || withoutCli === null) {
    return plan;
  }
  const retry = await planUpdate({
    ...input,
    base: onlyPackageJson(input.base),
    target: onlyPackageJson(input.target),
    readProject: async () => Buffer.from(withoutCli),
  });
  if (
    retry.files.some(({ action }) => action === "conflict") ||
    scriptsToChoose(retry).length > 0
  ) {
    return plan;
  }
  const merged = retry.files.map((file): PlannedFile => ({
    ...file,
    action: "merged",
    content: Buffer.from(
      restoreCliDependency(String(file.content), project.toString("utf8")),
    ),
  }));
  return {
    ...plan,
    files: plan.files.flatMap((file) =>
      file.path === PACKAGE_JSON ? merged : [file],
    ),
  };
}

async function packageJsonWithAddedCli(
  plan: UpdatePlan,
  cliVersion: string | undefined,
  readProject: PlanInput["readProject"],
): Promise<Buffer | null> {
  const planned = plan.files.find(({ path }) => path === PACKAGE_JSON);
  const content = planned ? planned.content : await readProject(PACKAGE_JSON);
  const added =
    content === null || cliVersion === undefined
      ? null
      : addCliDependency(content.toString("utf8"), cliVersion);
  return added === null ? null : Buffer.from(added);
}

function withPackageJson(plan: UpdatePlan, content: Buffer): UpdatePlan {
  return {
    ...plan,
    files: plan.files.map((file) =>
      file.path === PACKAGE_JSON
        ? { ...file, action: "merged", content }
        : file,
    ),
  };
}

function withOverlayMerges(
  plan: UpdatePlan,
  overlay: Map<string, Buffer>,
  target: SourceSnapshot,
): UpdatePlan {
  const planned = new Set(plan.files.map((file) => file.path));
  const merges = [...overlay]
    .filter(([path]) => !planned.has(path) && target.files.has(path))
    .map(([path, content]): PlannedFile => ({
      path,
      action: "merged",
      reason: null,
      content,
      mode: (target.files.get(path) as KitFile).mode,
    }));
  return {
    ...plan,
    files: [...plan.files, ...merges].sort((a, b) =>
      compareCodePoint(a.path, b.path),
    ),
  };
}

function assertTargetFormat(target: SourceSnapshot): void {
  if (target.config.gatoFormat < FIRST_GATO_FORMAT) {
    throw new Error(legacyTargetMessage(target.version));
  }
  assertSupportedGatoFormat(target.config.gatoFormat);
}

async function fileWrite(
  projectDir: string,
  path: string,
  action: "added" | "updated" | "removed",
  content: Buffer | null,
): Promise<Write> {
  const absolute = await writableInsideProject(projectDir, path);
  const mode =
    content === null
      ? null
      : ((await lstatIfExists(absolute))?.mode ?? 0o644) & PERMISSION_BITS;
  return {
    file: { path, action, reason: null, content, mode },
    absolute,
  };
}

async function migrationWrites(input: {
  projectDir: string;
  overlay: Map<string, Buffer>;
  planned: Set<string>;
  backup: boolean;
}): Promise<Write[]> {
  const { projectDir } = input;
  const writes: Write[] = [];
  if (input.backup) {
    writes.push(
      await fileWrite(
        projectDir,
        STATE_BACKUP_PATH,
        "added",
        await readFile(join(projectDir, GATO_STATE_PATH)),
      ),
    );
  }
  for (const [path, content] of input.overlay) {
    if (!input.planned.has(path)) {
      writes.push(await fileWrite(projectDir, path, "updated", content));
    }
  }
  return writes;
}

function migrationUndo(
  created: { createdFiles: string[]; createdDirectories: string[] },
  backupCurrent: boolean,
): string[] {
  const underGato = (path: string) =>
    path === GATO_DIR || path.startsWith(`${GATO_DIR}/`);
  const files = created.createdFiles.filter(
    (path) => underGato(path) && path !== STATE_BACKUP_PATH,
  );
  const line = undoMigrationLine(
    backupCurrent ? [GATO_STATE_PATH, ...files] : files,
    created.createdDirectories.filter(underGato),
  );
  return line === null ? [] : [line];
}

async function allTestsHints(projectDir: string): Promise<string[]> {
  const packageJson = await readIfExists(join(projectDir, PACKAGE_JSON));
  if (packageJson === null) {
    return [];
  }
  const { scripts } = JSON.parse(packageJson.toString("utf8")) as {
    scripts?: Record<string, string>;
  };
  return scripts?.["test:all"] === undefined ? [] : [ALL_TESTS_HINT];
}

async function planFillUnlessConflict(
  projectDir: string,
  state: GatoState,
  plan: UpdatePlan,
): Promise<PlannedWrite[]> {
  if (plan.files.some((file) => file.action === "conflict")) {
    return new Array<PlannedWrite>();
  }
  return planProjectFill(
    projectDir,
    state,
    new Map(
      plan.files
        .filter((file) => file.content !== null)
        .map((file) => [file.path, (file.content as Buffer).toString("utf8")]),
    ),
  );
}

export async function update(
  options: UpdateOptions,
): Promise<{ exitCode: 0 | 1 }> {
  const { projectDir, version, runner, log } = options;
  const project = await readProjectState(projectDir);
  const { state } = project;
  if (checkVersions(state.kitVersion, version) === "same") {
    log(`Project is already on GatoJS ${version}`);
    return { exitCode: 0 };
  }
  if (!options.dryRun) {
    await assertCleanTree(projectDir);
  }
  const overlay = await migrationOverlay(projectDir, options.cliVersion, state);
  const names = {
    name: state.project.name,
    slug: state.project.slug,
    snake: state.project.slug.replaceAll("-", "_"),
  };
  const modules = Object.keys(state.modules);
  const base = inGatoLayout(
    await readSourceSnapshot(options.baseKitDir, modules, names),
  );
  const targetConfig = await readSourceConfig(options.targetKitDir);
  const targetManifests = await readSourceManifests(options.targetKitDir);
  const projectEnv = await readProjectEnv(projectDir);
  const news = {
    breaking: breakingChangeLines({
      entries: await readBreakingChanges(options.targetKitDir),
      from: state.kitVersion,
      to: version,
      installed: modules,
    }),
    releaseNotes: releaseNotesLines(targetConfig.repo),
  };
  const added = newRequiredModules({
    installed: modules,
    manifests: targetManifests,
    version: targetConfig.version,
  });
  const target = await readSourceSnapshot(
    options.targetKitDir,
    [...modules, ...added],
    names,
  );
  if (target.version !== version) {
    throw new Error(
      `Target GatoJS checkout has version ${target.version}, expected ${version}`,
    );
  }
  assertTargetFormat(target);
  const targetCoreVersion = (
    target.manifests.find(
      (manifest) => manifest.name === "core",
    ) as ModuleManifest
  ).version;
  assertCoreSatisfies(
    [
      ...target.manifests,
      ...Object.values(state.projectModules).map((entry) => entry.manifest),
    ],
    targetCoreVersion,
  );
  const recordedHashes = Object.assign(
    {},
    ...Object.values(state.modules).map((entry) => entry.files),
  ) as Record<string, string>;
  const readProject = async (path: string) =>
    overlay.files.get(path) ??
    readIfExists(await insideProject(projectDir, path));
  const cliPlan = await planKeepingCli({
    base,
    target,
    recordedHashes,
    readProject,
  });
  const repeatedScripts = scriptsToChoose(cliPlan);
  const mergedPlan =
    repeatedScripts.length > 0 ? withConflictInPackageJson(cliPlan) : cliPlan;
  // WHY: adding the entry rewrites the JSON, which would drop one of two equal scripts.
  const addedCli =
    repeatedScripts.length > 0
      ? null
      : await packageJsonWithAddedCli(
          mergedPlan,
          options.cliVersion,
          readProject,
        );
  if (addedCli !== null) {
    overlay.files.set(PACKAGE_JSON, addedCli);
    overlay.steps.push(`migrate: add gato-cli to ${PACKAGE_JSON}`);
    overlay.cliDependencyRange = cliRangeFor(options.cliVersion as string);
  }
  const plan = withOverlayMerges(
    addedCli === null ? mergedPlan : withPackageJson(mergedPlan, addedCli),
    overlay.files,
    target,
  );
  const migrationSteps = [...project.steps, ...overlay.steps];
  const cliSteps = overlay.cliDependencyRange === null ? 0 : 1;
  const migrating = migrationSteps.length > cliSteps;
  const report = [
    ...planReport({
      plan,
      from: state.kitVersion,
      to: version,
      dryRun: options.dryRun,
    }),
    ...repeatedScripts.map(
      (name) => `${PACKAGE_JSON} has two "${name}" scripts: keep one`,
    ),
  ];
  const installing = installingLines(added, target.manifests);
  const hasConflict = plan.files.some((file) => file.action === "conflict");
  const undecided = new Set(
    plan.files
      .filter((file) => file.action === "needs decision")
      .map((file) => file.path),
  );
  const afterState = nextState(state, target, undecided);
  const plannedFill = await planFillUnlessConflict(
    projectDir,
    afterState,
    plan,
  );
  if (options.dryRun) {
    [
      ...migrationSteps,
      ...installing,
      ...report,
      ...updateSummary({
        filled: filledReport(previewReport(plannedFill)),
        ...news,
        steps: [],
      }),
    ].forEach((line) => log(line));
    return { exitCode: 0 };
  }

  for (const path of [
    GATO_STATE_PATH,
    ...(project.legacyPresent ? [LEGACY_STATE_PATH] : []),
    ...target.config.generatedFiles,
    ...REGION_FILES,
    ...(await schemaFiles(projectDir)),
  ]) {
    await writableInsideProject(projectDir, path);
  }
  const planWrites: Write[] = [];
  for (const file of plan.files) {
    if (file.content || file.action === "removed") {
      planWrites.push({
        file,
        absolute: await writableInsideProject(projectDir, file.path),
      });
    }
  }
  const created = await writeUpdate({
    projectDir,
    writes: [
      ...(await migrationWrites({
        projectDir,
        overlay: overlay.files,
        planned: new Set(planWrites.map(({ file }) => file.path)),
        backup: project.backupCurrent,
      })),
      ...planWrites,
    ],
    afterState: project.legacyPresent
      ? [await fileWrite(projectDir, LEGACY_STATE_PATH, "removed", null)]
      : [],
    state: afterState,
    migrating,
    log,
  });
  const returnedLines = ejectedFilesManagedIn(target, state).map(
    (path) =>
      `${path} belongs to the project now: removed it from ejected in ${GATO_STATE_PATH}`,
  );
  [...migrationSteps, ...installing, ...report, ...returnedLines].forEach(
    (line) => log(line),
  );
  const undoLines = migrating
    ? [UNDO_LINE, ...migrationUndo(created, project.backupCurrent)]
    : [UNDO_LINE];
  const installLine = overlay.cliDependencyRange
    ? [
        `Run npm install: package.json now asks for gato-cli ${overlay.cliDependencyRange} and package-lock.json does not yet`,
      ]
    : [];

  if (hasConflict) {
    if (migrating) {
      (await leftoverLines(projectDir)).forEach((line) => log(line));
    }
    updateSummary({ filled: [], ...news, steps: [] }).forEach((line) =>
      log(line),
    );
    log(
      "Resolve the conflicts, then run: npm run gato -- generate && npm install",
    );
    [...undoLines, ...installLine].forEach((line) => log(line));
    return { exitCode: 1 };
  }
  const filled = filledReport(await applyLocaleFill(projectDir, plannedFill));
  let notes: string[];
  try {
    ({ notes } = await generate(projectDir));
  } catch (error) {
    updateSummary({ filled, ...news, steps: [] }).forEach((line) => log(line));
    const migrationLines = migrating
      ? [...(await leftoverLines(projectDir, GENERATED_FILES)), ...undoLines]
      : [];
    throw new Error(
      [
        `Updated to GatoJS ${version}, but generate failed. Run: npm install, then npm run gato -- generate`,
        ...migrationLines,
        ...(options.install ? [] : installLine),
      ].join("\n"),
      { cause: error },
    );
  }
  notes.forEach((line) => log(line));
  if (migrating) {
    [...(await leftoverLines(projectDir)), ...undoLines].forEach((line) =>
      log(line),
    );
  }
  const summary = updateSummary({
    filled,
    ...news,
    steps: [
      ...(options.install ? [] : installLine),
      ...successHints(base, target),
      ...movedVariableHints({
        projectEnv,
        installed: modules,
        target: { ...target, manifests: targetManifests },
      }),
      ...(filled.length > 0 ? [TRANSLATE_HINT] : []),
      ...(await allTestsHints(projectDir)),
    ],
  });
  try {
    if (options.install) {
      await runner("npm", ["install"], projectDir);
    }
  } catch (error) {
    throw new Error(
      `Updated to GatoJS ${version}, but npm install failed. Run: npm install`,
      { cause: error },
    );
  } finally {
    summary.forEach((line) => log(line));
  }
  return { exitCode: undecided.size > 0 ? 1 : 0 };
}

async function bundleKitVersion(bundleKitDir: string): Promise<string | null> {
  if (
    !existsSync(join(bundleKitDir, "gato", "gato.json")) &&
    !existsSync(join(bundleKitDir, "kit", "kit.json"))
  ) {
    return null;
  }
  return (await readSourceConfig(bundleKitDir)).version;
}

async function delegateToTarget(input: {
  projectDir: string;
  args: UpdateArgs;
  source: string;
  targetKitDir: string;
  runner: Runner;
}): Promise<{ exitCode: 0 | 1 }> {
  const { args, targetKitDir } = input;
  const flags = [
    ...(args.dryRun ? ["--dry-run"] : []),
    ...(args.install ? [] : ["--no-install"]),
  ];
  try {
    await input.runner(
      "node",
      [
        join(targetKitDir, ".gato/bin/gato.mjs"),
        "update",
        args.version,
        "--from-source",
        targetKitDir,
        "--source",
        input.source,
        ...flags,
      ],
      input.projectDir,
    );
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    if (typeof code === "string") {
      throw new Error(
        `Could not run the bundle of GatoJS ${args.version}: ${message}`,
        { cause: error },
      );
    }
    // WHY: proces potomny wypisał już swój błąd; jego kod wyjścia staje się kodem komendy
    return { exitCode: 1 };
  }
  return { exitCode: 0 };
}

type UpdateFromSourceOptions = {
  projectDir: string;
  args: UpdateArgs;
  envSource: string | undefined;
  bundleKitDir: string;
  runner: Runner;
  log: (line: string) => void;
  tmpRoot: string;
  cliVersion?: string;
  afterUpdate?: () => Promise<void>;
};

export async function updateFromSource(
  options: UpdateFromSourceOptions,
): Promise<{ exitCode: 0 | 1 }> {
  const { projectDir, args } = options;
  if (args.version !== LATEST) {
    return updateToVersion(options);
  }
  const { state } = await readProjectState(projectDir);
  const latest = await readLatestVersion(
    sourceLocation({
      kitFlag: args.kit,
      envSource: options.envSource,
      state,
      projectDir,
    }),
  );
  const order = compareVersions(latest, state.kitVersion);
  if (order < 0) {
    options.log(
      `Project has GatoJS ${state.kitVersion}, newer than the latest stable version ${latest}: nothing to update`,
    );
    return { exitCode: 0 };
  }
  if (order > 0) {
    options.log(
      `Latest GatoJS version: ${latest} (the project is on ${state.kitVersion})`,
    );
  }
  return updateToVersion({ ...options, args: { ...args, version: latest } });
}

async function updateToVersion(
  options: UpdateFromSourceOptions,
): Promise<{ exitCode: 0 | 1 }> {
  const { projectDir, args, runner } = options;
  const { state } = await readProjectState(projectDir);
  if (checkVersions(state.kitVersion, args.version) === "same") {
    options.log(`Project is already on GatoJS ${args.version}`);
    return { exitCode: 0 };
  }
  if (!args.dryRun) {
    await assertCleanTree(projectDir);
  }
  const source = sourceLocation({
    kitFlag: args.kit,
    envSource: options.envSource,
    state,
    projectDir,
  });
  const bundleVersion =
    args.fromKit === null ? await bundleKitVersion(options.bundleKitDir) : null;
  if (bundleVersion !== null && bundleVersion !== args.version) {
    throw new Error(
      `The bundle comes from GatoJS ${bundleVersion}, but the update targets ${args.version}`,
    );
  }
  const tmpDir = await mkdtemp(join(options.tmpRoot, "gato-update-"));
  try {
    const clone = (version: string, name: string) =>
      cloneSourceVersion({ source, version, runner, tmpDir, name });
    if (args.fromKit === null && bundleVersion === null) {
      const target = await cloneSourceCheckout({
        source,
        version: args.version,
        runner,
        tmpDir,
        name: "target",
      });
      if (target.config.gatoFormat < FIRST_GATO_FORMAT) {
        throw new Error(legacyTargetMessage(args.version));
      }
      return await delegateToTarget({
        projectDir,
        args,
        source,
        targetKitDir: target.dir,
        runner,
      });
    }
    const targetKitDir =
      args.fromKit === null
        ? await clone(args.version, "target")
        : resolve(args.fromKit);
    const outcome = await update({
      projectDir,
      version: args.version,
      baseKitDir: await clone(state.kitVersion, "base"),
      targetKitDir,
      dryRun: args.dryRun,
      install: args.install,
      cliVersion: options.cliVersion,
      runner,
      log: options.log,
    });
    if (!args.dryRun) {
      await options.afterUpdate?.();
    }
    return outcome;
  } finally {
    await rm(tmpDir, { recursive: true });
  }
}
