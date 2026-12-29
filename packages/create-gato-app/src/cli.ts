import { existsSync, readdirSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { parseCliArgs, USAGE, type CreateCliArgs } from "./args.js";
import {
  enclosingRepository,
  type EnclosingRepository,
} from "./enclosing-repository.js";
import { formatRefusal, gatoFormatOf } from "./gato-format.js";
import {
  fetchKitGatoJsonIfReadable,
  fetchKitPackageJson,
  GitHubTokenRejectedError,
  resolveKitVersion,
  resolveToken,
  type FetchLike,
} from "./github.js";
import { downloadKit, type Spawn } from "./source-download.js";
import {
  nodeRangesFromPackageJson,
  readKitPackageJson,
} from "./source-engines.js";
import { checkNodeVersion } from "./node-version.js";
import {
  assertProjectName,
  projectNameProblem,
  suggestProjectName,
} from "./project-name.js";
import { askProjectName, CancelledError, type Prompter } from "./questions.js";
import { InterruptedError, type Ui } from "./ui.js";
import {
  INTERRUPTED_EXIT_CODE,
  runWizard,
  spawnQuiet,
  type WizardProject,
} from "./wizard.js";

export type CliDeps = {
  platform: NodeJS.Platform;
  nodeVersion: string;
  nodePath: string;
  gatoBin: string;
  env: Record<string, string | undefined>;
  cwd: string;
  homeDir: string;
  packageVersion: string;
  fetch: FetchLike;
  spawn: Spawn;
  ghAuthToken: () => Promise<string | null>;
  makeTempDir: () => Promise<string>;
  removeDir: (dir: string) => Promise<void>;
  interactive: boolean;
  prompter: Prompter;
  ui: Ui;
  isPortBusy: (port: number) => Promise<boolean>;
  randomBytes: (size: number) => Uint8Array;
  log: (line: string) => void;
  error: (line: string) => void;
};

const TOKEN_RETRY_WARNING =
  "GitHub rejected the token (401); retrying without it.";
const NO_TERMINAL =
  "No terminal for questions: pass --yes to accept defaults (and flags such as --modules or --admin-email for the rest).";
const LAST_KIT_CREATOR = "0.3.19";
const FIRST_GATO_VERSION = "0.60.0";
const FIRST_GATO_MINOR = 60;
const CANCELLED =
  "Cancelled. Nothing was created. Run npx create-gato-app again to start over.";
const STOPPED = "Stopped. Nothing was created.";
const WINDOWS_UNSUPPORTED =
  "create-gato-app does not run on Windows directly yet. Run it inside WSL2 (https://learn.microsoft.com/windows/wsl/install), in a Linux directory such as ~/projects.";
const INTRO = "create-gato-app";
const DEFAULT_PROJECT_DIRECTORY = "my-gato-app";

function withSingleIntro(ui: Ui): Ui {
  let shown = false;
  return {
    ...ui,
    intro: (title) => {
      if (!shown) {
        shown = true;
        ui.intro(title);
      }
    },
  };
}

type ProjectArgs = CreateCliArgs & { target: string };

class StopError extends Error {
  name = "StopError";
}

function checkNode(
  deps: CliDeps,
  args: CreateCliArgs,
  packageJson: unknown,
): void {
  const { ranges, warning } = nodeRangesFromPackageJson(packageJson);
  if (warning !== null) {
    deps.error(warning);
  }
  const verdict = checkNodeVersion({
    version: deps.nodeVersion,
    willInstall: args.install,
    ranges,
  });
  if (verdict.kind === "refuse") {
    throw new StopError(verdict.message);
  }
  if (verdict.kind === "warn") {
    deps.error(verdict.message);
  }
}

function refusalFor(version: string): StopError {
  return new StopError(
    `GatoJS ${version} needs create-gato-app ${LAST_KIT_CREATOR}: npx create-gato-app@${LAST_KIT_CREATOR} <dir> --kit-version ${version}`,
  );
}

function isBeforeFirstGatoRelease(version: string): boolean {
  const [major, minor] = version.split(".").map(Number) as [number, number];
  return major === 0 && minor < FIRST_GATO_MINOR;
}

function assertSupportedGatoVersion(version: string | null): void {
  if (version !== null && isBeforeFirstGatoRelease(version)) {
    throw refusalFor(version);
  }
}

async function legacyVersionOf(sourceDir: string): Promise<unknown> {
  try {
    const text = await readFile(join(sourceDir, "kit/kit.json"), "utf8");
    return (JSON.parse(text) as { version?: unknown }).version;
  } catch {
    return undefined;
  }
}

async function assertGatoLayout(
  sourceDir: string,
  tagVersion: string | null,
): Promise<void> {
  if (existsSync(join(sourceDir, "gato/gato.json"))) {
    return;
  }
  const legacy = await legacyVersionOf(sourceDir);
  const version = typeof legacy === "string" ? legacy : tagVersion;
  if (version === null) {
    throw new StopError(
      `${sourceDir} has no gato/gato.json: it is not a GatoJS ${FIRST_GATO_VERSION} or newer checkout; older ones need create-gato-app ${LAST_KIT_CREATOR}`,
    );
  }
  throw refusalFor(version);
}

function assertSupportedFormat(
  deps: CliDeps,
  args: ProjectArgs,
  gatoVersion: string | null,
  gatoJson: unknown,
): void {
  const format = gatoFormatOf(gatoJson);
  if (format === null) {
    return;
  }
  const refusal = formatRefusal({
    gatoVersion,
    format,
    packageVersion: deps.packageVersion,
    target: args.target,
  });
  if (refusal !== null) {
    throw new StopError(refusal);
  }
}

async function localGatoJson(sourceDir: string): Promise<unknown> {
  try {
    return JSON.parse(
      await readFile(join(sourceDir, "gato/gato.json"), "utf8"),
    ) as unknown;
  } catch {
    return null;
  }
}

function notEmptyMessage(projectDir: string): string {
  return `Directory ${projectDir} exists and is not empty; choose another name or empty it.`;
}

async function assertEmptyTarget(projectDir: string): Promise<void> {
  if (existsSync(projectDir) && (await readdir(projectDir)).length > 0) {
    throw new StopError(notEmptyMessage(projectDir));
  }
}

function directoryOf(answer: string): string {
  return answer.trim() || DEFAULT_PROJECT_DIRECTORY;
}

function directoryProblem(
  cwd: string,
  answer: string,
  name: string | null,
): string | undefined {
  const target = directoryOf(answer);
  const nameProblem = projectNameProblem(cwd, target, name);
  if (nameProblem !== null) {
    return nameProblem;
  }
  const projectDir = resolve(cwd, target);
  if (existsSync(projectDir) && readdirSync(projectDir).length > 0) {
    return notEmptyMessage(projectDir);
  }
  return undefined;
}

async function targetOf(deps: CliDeps, args: CreateCliArgs): Promise<string> {
  if (args.target !== null) {
    return args.target;
  }
  if (args.yes || !deps.interactive) {
    throw new StopError(`Missing project directory.\n${USAGE}`);
  }
  deps.ui.intro(INTRO);
  const answer = await deps.prompter.text({
    message: "Project directory",
    defaultValue: DEFAULT_PROJECT_DIRECTORY,
    placeholder: DEFAULT_PROJECT_DIRECTORY,
    validate: (value) => directoryProblem(deps.cwd, value, args.name),
  });
  return directoryOf(answer);
}

async function downloadAndRun(
  deps: CliDeps,
  args: ProjectArgs,
  projectDir: string,
  token: string | null,
  createdByRun: boolean,
  project: WizardProject,
): Promise<number> {
  const version = await resolveKitVersion({
    requested: args.gatoVersion,
    fetch: deps.fetch,
    token,
  });
  checkNode(
    deps,
    args,
    await fetchKitPackageJson({ fetch: deps.fetch, token, version }),
  );
  assertSupportedFormat(
    deps,
    args,
    version,
    await fetchKitGatoJsonIfReadable({ fetch: deps.fetch, token, version }),
  );
  deps.ui.intro(INTRO);
  const workDir = await deps.makeTempDir();
  try {
    const kitDir = await deps.ui.task(`Downloading GatoJS v${version}`, () =>
      downloadKit({
        version,
        token,
        fetch: deps.fetch,
        spawn: deps.spawn,
        workDir,
      }),
    );
    await assertGatoLayout(kitDir, version);
    return await runWizard(
      deps,
      args,
      kitDir,
      projectDir,
      createdByRun,
      project,
    );
  } finally {
    await deps.removeDir(workDir);
  }
}

async function createFromDownload(
  deps: CliDeps,
  args: ProjectArgs,
  projectDir: string,
  createdByRun: boolean,
  project: WizardProject,
): Promise<number> {
  const token = await resolveToken({
    env: deps.env,
    ghAuthToken: deps.ghAuthToken,
  });
  try {
    return await downloadAndRun(
      deps,
      args,
      projectDir,
      token,
      createdByRun,
      project,
    );
  } catch (error) {
    if (!(error instanceof GitHubTokenRejectedError)) {
      throw error;
    }
    // WHY: the kit repository is public, so a stale or wrong token should not block the download.
    deps.error(TOKEN_RETRY_WARNING);
    return await downloadAndRun(
      deps,
      args,
      projectDir,
      null,
      createdByRun,
      project,
    );
  }
}

function repositoryAround(
  deps: CliDeps,
  projectDir: string,
): Promise<EnclosingRepository | null> {
  return enclosingRepository({
    projectDir,
    homeDir: deps.homeDir,
    runGit: (args, cwd) => spawnQuiet(deps, cwd, "git", args),
  });
}

function nameFrom(repository: EnclosingRepository | null): string | null {
  return repository === null
    ? null
    : suggestProjectName(basename(repository.root));
}

async function slugOf(
  deps: CliDeps,
  args: CreateCliArgs,
  repository: EnclosingRepository | null,
  suggested: string,
): Promise<string> {
  if (repository === null || args.name !== null || args.yes) {
    return suggested;
  }
  deps.ui.intro(INTRO);
  return askProjectName(deps.prompter, suggested);
}

async function create(
  runDeps: CliDeps,
  parsedArgs: CreateCliArgs,
): Promise<number> {
  const deps: CliDeps = { ...runDeps, ui: withSingleIntro(runDeps.ui) };
  assertSupportedGatoVersion(parsedArgs.gatoVersion);
  if (parsedArgs.name !== null) {
    assertProjectName(deps.cwd, ".", parsedArgs.name);
  }
  const args: ProjectArgs = {
    ...parsedArgs,
    target: await targetOf(deps, parsedArgs),
  };
  const projectDir = resolve(deps.cwd, args.target);
  const repository = args.git ? await repositoryAround(deps, projectDir) : null;
  const name = args.name ?? nameFrom(repository);
  assertProjectName(deps.cwd, args.target, name);
  const createdByRun = !existsSync(projectDir);
  await assertEmptyTarget(projectDir);
  if (!args.yes && !deps.interactive) {
    throw new StopError(NO_TERMINAL);
  }
  const project: WizardProject = {
    slug: await slugOf(deps, args, repository, name ?? basename(projectDir)),
    repository,
  };
  if (args.source === null) {
    return createFromDownload(deps, args, projectDir, createdByRun, project);
  }
  const kitDir = resolve(deps.cwd, args.source);
  checkNode(deps, args, await readKitPackageJson(kitDir));
  assertSupportedFormat(deps, args, null, await localGatoJson(kitDir));
  await assertGatoLayout(kitDir, null);
  deps.ui.intro(INTRO);
  return runWizard(deps, args, kitDir, projectDir, createdByRun, project);
}

export async function run(argv: string[], deps: CliDeps): Promise<number> {
  try {
    const args = parseCliArgs(argv);
    if (args.kind === "help") {
      deps.log(USAGE);
      return 0;
    }
    if (args.kind === "version") {
      deps.log(deps.packageVersion);
      return 0;
    }
    if (deps.platform === "win32") {
      throw new StopError(WINDOWS_UNSUPPORTED);
    }
    return await create(deps, args);
  } catch (error) {
    if (error instanceof CancelledError) {
      deps.ui.outro(CANCELLED);
      return 1;
    }
    if (error instanceof InterruptedError) {
      deps.error(STOPPED);
      return INTERRUPTED_EXIT_CODE;
    }
    deps.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
