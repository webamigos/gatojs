import { chmod, readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import type { CreateCliArgs } from "./args.js";
import type { CliDeps } from "./cli.js";
import {
  clonedRepositoryIn,
  replacedFilesNote,
  restoreDirectory,
  type ClonedRepository,
} from "./cloned-repository.js";
import { gatoCreateCommand } from "./delegate.js";
import {
  pathFrom,
  realPathOf,
  type EnclosingRepository,
} from "./enclosing-repository.js";
import {
  envEntries,
  randomSuffix,
  setEnvValues,
  SUFFIX_LENGTH,
  wizardEnvValues,
} from "./env-file.js";
import { ignoredByRepository, type IgnoredFiles } from "./ignored-files.js";
import type { SpawnResult } from "./source-download.js";
import { readSourceModules } from "./source-modules.js";
import { isAtLeast } from "./source-version.js";
import {
  displayDir,
  nextSteps,
  shellQuote,
  type Outcome,
  type OwnDatabase,
  type RepositoryOutcome,
} from "./next-steps.js";
import { untranslatedLocalesNote } from "./locale-code.js";
import { settlePorts } from "./project-ports.js";
import {
  collectAnswers,
  DEFAULT_REDIS_URL,
  type Answers,
} from "./questions.js";
import { InterruptedError } from "./ui.js";

const OUTPUT_TAIL_LINES = 40;
const S3_PROFILE = "s3";
const DEFAULT_APP_URL = "http://localhost:3000";
const DEFAULT_MAILPIT_UI_PORT = "8025";
const JOBS_MODULE = "jobs";
const SUBFOLDER_VERSION = "0.161.0";
const REPORTED_BY_SUBFOLDER = /^(Skipped|Git hooks) /;
const GIT_CONFIG_NOT_SET = 1;
export const INTERRUPTED_EXIT_CODE = 130;

export type WizardProject = {
  slug: string;
  repository: EnclosingRepository | null;
  isInsideRepository: boolean;
  isClone: boolean;
};

type Context = {
  deps: CliDeps;
  projectDir: string;
  project: WizardProject;
  createdByRun: boolean;
  clone: ClonedRepository | null;
  dockerStarted: boolean;
  projectComplete: boolean;
  hooksPathUnsetBeforeInstall: boolean;
};

function tail(result: SpawnResult): string {
  const output = `${result.stderr}\n${result.stdout}`.trim();
  return output.split("\n").slice(-OUTPUT_TAIL_LINES).join("\n");
}

export async function spawnQuiet(
  deps: CliDeps,
  cwd: string,
  command: string,
  args: string[],
): Promise<SpawnResult> {
  try {
    return await deps.spawn(command, args, { cwd, stdio: "pipe" });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { code: 127, stdout: "", stderr: detail };
  }
}

function runQuiet(
  { deps, projectDir }: Context,
  command: string,
  args: string[],
): Promise<SpawnResult> {
  return spawnQuiet(deps, projectDir, command, args);
}

const DOCKER_NOT_FOUND =
  "Docker not found (docker info failed): the database will not be started with Docker.";

async function checkDockerBeforeQuestions(
  deps: CliDeps,
  args: CreateCliArgs,
): Promise<boolean> {
  if (!args.install || !args.docker || args.database === "own") {
    return true;
  }
  // WHY: the project directory does not exist yet, so docker info runs in the current directory.
  const info = await spawnQuiet(deps, deps.cwd, "docker", ["info"]);
  if (info.code !== 0) {
    deps.ui.warn(DOCKER_NOT_FOUND);
    return false;
  }
  return true;
}

async function assemble(
  context: Context,
  args: CreateCliArgs,
  kitDir: string,
  answers: Answers,
): Promise<void> {
  const { deps, projectDir } = context;
  const { command, args: commandArgs } = gatoCreateCommand({
    nodePath: deps.nodePath,
    gatoBin: deps.gatoBin,
    kitDir,
    projectDir,
    slug: context.project.slug,
    answers,
    cliSource: args.cliSource,
  });
  const result = await deps.ui.task("Assembling the project", () =>
    deps.spawn(command, commandArgs, { cwd: deps.cwd, stdio: "pipe" }),
  );
  if (result.code !== 0) {
    throw new Error(
      `Assembling the project failed (gato create exited with ${result.code}):\n${tail(result)}`,
    );
  }
}

async function writeEnv(context: Context, text: string): Promise<void> {
  const envPath = join(context.projectDir, ".env");
  await writeFile(envPath, text, { mode: 0o600 });
  await chmod(envPath, 0o600);
}

async function writeWizardEnv(
  context: Context,
  answers: Answers,
): Promise<string> {
  const existing = await readFile(join(context.projectDir, ".env"), "utf8");
  const text = setEnvValues(
    existing,
    wizardEnvValues({
      existing,
      slug: context.project.slug,
      suffix: randomSuffix(context.deps.randomBytes(SUFFIX_LENGTH)),
      storage: answers.storage,
      mail: answers.mail,
      database: answers.database,
      redisUrl: answers.redisUrl,
    }),
  );
  await writeEnv(context, text);
  return text;
}

async function choosePorts(
  context: Context,
  input: {
    envText: string;
    profiles: string[];
    ownDatabase: boolean;
    dockerStarts: boolean;
    hasWorker: boolean;
  },
): Promise<boolean> {
  const { deps, projectDir } = context;
  return settlePorts({
    deps,
    envText: input.envText,
    compose: input.ownDatabase
      ? ""
      : await readFile(join(projectDir, "docker-compose.yml"), "utf8"),
    profiles: input.profiles,
    dockerStarts: input.dockerStarts,
    hasWorker: input.hasWorker,
    save: (text) => writeEnv(context, text),
  });
}

async function startDocker(
  context: Context,
  profiles: string[],
): Promise<boolean> {
  const { deps } = context;
  const info = await runQuiet(context, "docker", ["info"]);
  if (info.code !== 0) {
    deps.error(
      "Docker is not available (docker info failed), so the database was not started. Start Docker and run the remaining steps below.",
    );
    return false;
  }
  const profileArgs = profiles.flatMap((profile) => ["--profile", profile]);
  const up = await deps.ui.task("Starting Docker services", () => {
    context.dockerStarted = true;
    return runQuiet(context, "docker", [
      "compose",
      ...profileArgs,
      "up",
      "-d",
      "--wait",
    ]);
  });
  if (up.code !== 0) {
    deps.error(`docker compose up failed:\n${tail(up)}`);
    return false;
  }
  return true;
}

function readHooksPath(
  deps: CliDeps,
  repository: EnclosingRepository,
): Promise<SpawnResult> {
  return spawnQuiet(deps, repository.root, "git", [
    "config",
    "--local",
    "core.hooksPath",
  ]);
}

async function install(context: Context): Promise<boolean> {
  const { repository } = context.project;
  if (repository !== null) {
    const { code } = await readHooksPath(context.deps, repository);
    context.hooksPathUnsetBeforeInstall = code === GIT_CONFIG_NOT_SET;
  }
  const result = await context.deps.ui.task(
    "Installing dependencies (npm install)",
    () => runQuiet(context, "npm", ["install"]),
  );
  if (result.code !== 0) {
    context.deps.error(`npm install failed:\n${tail(result)}`);
    return false;
  }
  return true;
}

async function completeLockfile(context: Context): Promise<void> {
  const result = await context.deps.ui.task(
    "Completing package-lock.json",
    () =>
      runQuiet(context, "npm", [
        "install",
        "--package-lock-only",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
      ]),
  );
  if (result.code !== 0) {
    context.deps.ui.warn(
      `Could not complete package-lock.json, so npm ci will fail until you run npm install:\n${tail(result)}`,
    );
  }
}

function migrateFailure(ownDatabase: boolean): string {
  return ownDatabase
    ? "prisma migrate dev failed (is PostgreSQL running at DATABASE_URL in .env?)"
    : "prisma migrate dev failed";
}

async function migrate(
  context: Context,
  ownDatabase: boolean,
): Promise<boolean> {
  const result = await context.deps.ui.task(
    "Creating the database schema (prisma migrate dev)",
    () =>
      runQuiet(context, "npx", ["prisma", "migrate", "dev", "--name", "init"]),
  );
  if (result.code !== 0) {
    context.deps.error(`${migrateFailure(ownDatabase)}:\n${tail(result)}`);
    return false;
  }
  return true;
}

async function createAdmin(context: Context, email: string): Promise<boolean> {
  const { deps, projectDir } = context;
  deps.ui.step(`Creating the first admin (${email})`);
  let code: number;
  try {
    code = (
      await deps.spawn("npm", ["run", "admin:create", "--", "--email", email], {
        cwd: projectDir,
        stdio: "inherit",
      })
    ).code;
  } catch (error) {
    deps.error(
      `admin:create failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
  if (code !== 0) {
    deps.error(`admin:create failed (exit ${code}).`);
    return false;
  }
  return true;
}

function adminPasswordFromEnv(deps: CliDeps): boolean {
  return Boolean(deps.env.ADMIN_PASSWORD);
}

function canShowAdminPassword(deps: CliDeps): boolean {
  return deps.interactive || adminPasswordFromEnv(deps);
}

async function readProjectEnv(
  context: Context,
): Promise<Record<string, string>> {
  return envEntries(await readFile(join(context.projectDir, ".env"), "utf8"));
}

function ownDatabaseOf(args: CreateCliArgs, answers: Answers): OwnDatabase {
  if (answers.database.kind === "own") {
    return "configured";
  }
  return args.install && !args.docker ? "unconfigured" : "none";
}

function hasJobs(answers: Answers): boolean {
  return answers.modules.includes(JOBS_MODULE);
}

function jobsWithoutRedis(answers: Answers): boolean {
  return (
    answers.database.kind === "own" &&
    hasJobs(answers) &&
    answers.redisUrl === null
  );
}

function usesLocalMailpit(answers: Answers): boolean {
  return answers.mail.provider === "smtp" && answers.mail.localMailpit;
}

async function commit(context: Context, version: string): Promise<boolean> {
  const add = await runQuiet(context, "git", ["add", "-A"]);
  const result =
    add.code === 0
      ? await runQuiet(context, "git", [
          "commit",
          "-q",
          "--no-verify",
          "-m",
          `chore: initial commit from GatoJS v${version}`,
        ])
      : add;
  if (result.code !== 0) {
    context.deps.ui.warn(
      `Could not create the first commit (${tail(result) || `exit ${result.code}`}); configure git and commit by hand.`,
    );
    return false;
  }
  return true;
}

async function removeProject({
  deps,
  projectDir,
  createdByRun,
  clone,
}: Context): Promise<void> {
  if (createdByRun) {
    await deps.removeDir(projectDir);
    return;
  }
  await restoreDirectory(projectDir, clone, deps.removeDir);
}

async function findCloneAgain(context: Context): Promise<void> {
  const { deps, projectDir, project } = context;
  context.clone = await clonedRepositoryIn(projectDir, (args, cwd) =>
    spawnQuiet(deps, cwd, "git", args),
  );
  if ((context.clone !== null) !== project.isClone) {
    throw new Error(
      `Directory ${projectDir} changed during the questions; run create-gato-app again.`,
    );
  }
}

async function assertOwnPackage(context: Context): Promise<void> {
  const { projectDir } = context;
  const result = await runQuiet(context, "npm", ["prefix"]);
  const npmDir = result.stdout.trim();
  if (result.code !== 0 || npmDir === "") {
    return;
  }
  const path = pathFrom(await realPathOf(npmDir), await realPathOf(projectDir));
  if (path === "") {
    return;
  }
  await removeProject(context);
  throw new Error(
    `npm treats ${path} as a workspace of ${npmDir}, and a GatoJS project needs its own package-lock.json. Add "!${path}" to workspaces in ${npmDir}/package.json, then run create-gato-app again.`,
  );
}

async function ignoredFiles(
  { deps, projectDir }: Context,
  repository: EnclosingRepository,
): Promise<IgnoredFiles | null> {
  const entries = await readdir(projectDir, {
    recursive: true,
    withFileTypes: true,
  });
  return ignoredByRepository({
    repository,
    files: entries
      .filter((entry) => !entry.isDirectory())
      .map((entry) => relative(projectDir, join(entry.parentPath, entry.name))),
    runGit: (args, cwd) => spawnQuiet(deps, cwd, "git", args),
  });
}

async function connectToRepository(
  context: Context,
  version: string,
): Promise<Pick<RepositoryOutcome, "subfolder" | "gitHooks">> {
  const { deps } = context;
  if (!isAtLeast(version, SUBFOLDER_VERSION)) {
    deps.ui.warn(
      `GatoJS ${version} cannot run its workflows from a subfolder. Update to ${SUBFOLDER_VERSION} or newer, then run npx gato subfolder.`,
    );
    return { subfolder: "unsupported", gitHooks: false };
  }
  context.projectComplete = true;
  const result = await deps.ui.task(
    "Connecting the project to its repository (gato subfolder)",
    () => runQuiet(context, deps.nodePath, [deps.gatoBin, "subfolder"]),
  );
  if (result.code !== 0) {
    deps.ui.warn(
      `gato subfolder failed (${tail(result) || `exit ${result.code}`}); run npx gato subfolder in the project.`,
    );
    return { subfolder: "failed", gitHooks: false };
  }
  const reported = result.stdout
    .split("\n")
    .filter((line) => REPORTED_BY_SUBFOLDER.test(line));
  reported.forEach((line) => deps.ui.warn(line));
  return {
    subfolder: "done",
    gitHooks: !reported.some((line) => line.startsWith("Git hooks ")),
  };
}

async function readStateFile(
  projectDir: string,
  path: string,
): Promise<Record<string, unknown> | null> {
  try {
    return JSON.parse(await readFile(join(projectDir, path), "utf8")) as Record<
      string,
      unknown
    >;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

async function gatoVersionOf(projectDir: string): Promise<string> {
  const gatoState = await readStateFile(projectDir, ".gato/state.json");
  const version = gatoState?.gatoVersion;
  return typeof version === "string" ? version : "unknown";
}

function profilesFor(answers: Answers): string[] {
  return answers.storage?.provider === "s3" && answers.storage.localMinio
    ? [S3_PROFILE]
    : [];
}

async function readShippedLocales(kitDir: string): Promise<string[]> {
  const entries = await readdir(join(kitDir, "src", "app", "messages")).catch(
    () => [] as string[],
  );
  return entries
    .filter((entry) => entry.endsWith(".json"))
    .map((entry) => entry.slice(0, -".json".length))
    .sort();
}

function finalMessage(
  failed: boolean,
  outcome: Outcome,
  title: string,
): string {
  if (failed) {
    return `The project is in ${outcome.dir}, but some steps did not finish (see above).`;
  }
  if (!outcome.migrated) {
    return `Created ${title} in ${outcome.dir}. Finish the setup with the steps below.`;
  }
  return `Done: ${title} is ready in ${outcome.dir}.`;
}

async function setUp(
  context: Context,
  args: CreateCliArgs,
  kitDir: string,
): Promise<number> {
  const { deps, projectDir } = context;
  const { repository } = context.project;
  const dockerAvailable = await checkDockerBeforeQuestions(deps, args);
  const shippedLocales = await readShippedLocales(kitDir);
  const answers = await collectAnswers({
    args,
    slug: context.project.slug,
    modules: await readSourceModules(kitDir),
    shippedLocales,
    prompter: deps.prompter,
    dockerAvailable,
  });
  const localesNote = untranslatedLocalesNote(answers.locales, shippedLocales);
  if (localesNote !== null) {
    deps.ui.info(localesNote);
  }
  await findCloneAgain(context);
  await assemble(context, args, kitDir, answers);
  if (context.project.isInsideRepository) {
    await assertOwnPackage(context);
  }
  const ignored =
    repository === null ? null : await ignoredFiles(context, repository);
  const replacedNote =
    context.clone === null ? null : replacedFilesNote(context.clone);
  if (replacedNote !== null) {
    deps.ui.info(replacedNote);
  }
  const envText = await writeWizardEnv(context, answers);
  const version = await gatoVersionOf(projectDir);
  const profiles = profilesFor(answers);
  const outcome: Outcome = {
    dir: displayDir(deps.cwd, projectDir),
    git: args.git && repository === null,
    installed: false,
    committed: false,
    dockerUp: false,
    profiles,
    migrated: false,
    adminCreated: false,
    adminEmail: answers.adminEmail,
    ownDatabase: ownDatabaseOf(args, answers),
    adminPasswordFromEnv: adminPasswordFromEnv(deps),
    appUrl: DEFAULT_APP_URL,
    mailpitUrl: null,
    hasJobs: hasJobs(answers),
    repository: null,
  };
  const ownDatabase = answers.database.kind === "own";
  if (jobsWithoutRedis(answers)) {
    deps.ui.warn(
      `The jobs worker needs Redis: set REDIS_URL in .env (now ${DEFAULT_REDIS_URL}).`,
    );
  }
  const dockerStarts = answers.setup && !ownDatabase;
  const portsSettled = await choosePorts(context, {
    envText,
    profiles,
    ownDatabase,
    dockerStarts,
    hasWorker: hasJobs(answers),
  });
  let failed = !portsSettled;
  if (dockerStarts && portsSettled) {
    outcome.dockerUp = await startDocker(context, profiles);
    failed = !outcome.dockerUp;
  }
  if (outcome.git && context.clone === null) {
    const init = await runQuiet(context, "git", ["init", "-q"]);
    if (init.code !== 0) {
      deps.ui.warn(
        `git init failed (${tail(init)}); the project has no repository.`,
      );
      outcome.git = false;
    }
  }
  if (args.install) {
    outcome.installed = await install(context);
    failed ||= !outcome.installed;
  } else {
    await completeLockfile(context);
  }
  if (
    outcome.installed &&
    (outcome.dockerUp || (ownDatabase && answers.setup))
  ) {
    outcome.migrated = await migrate(context, ownDatabase);
    failed ||= !outcome.migrated;
  }
  if (outcome.migrated && answers.adminEmail !== null) {
    if (canShowAdminPassword(deps)) {
      outcome.adminCreated = await createAdmin(context, answers.adminEmail);
      failed ||= !outcome.adminCreated;
    } else {
      deps.ui.info(
        `Skipped creating the admin: no terminal to show its generated password. Run it later in a terminal: npm run admin:create -- --email ${shellQuote(answers.adminEmail)}`,
      );
    }
  }
  if (outcome.git && outcome.installed) {
    outcome.committed = await commit(context, version);
  }
  if (repository !== null) {
    const { subfolder, gitHooks } = await connectToRepository(context, version);
    outcome.repository = {
      root: repository.root,
      prefix: repository.prefix,
      subfolder,
      gitHooks: gitHooks && outcome.installed,
      ignored,
    };
  }
  const projectEnv = { ...(await readProjectEnv(context)), ...deps.env };
  outcome.appUrl = projectEnv.APP_URL || DEFAULT_APP_URL;
  if (outcome.dockerUp && usesLocalMailpit(answers)) {
    outcome.mailpitUrl = `http://localhost:${projectEnv.MAILPIT_UI_PORT || DEFAULT_MAILPIT_UI_PORT}`;
  }
  deps.ui.note("Next steps", nextSteps(outcome));
  deps.ui.outro(finalMessage(failed, outcome, answers.title));
  return failed ? 1 : 0;
}

const DOCKER_HINT =
  " Its Docker services may be running: stop them with docker compose down -v in that directory.";

function keptMessage(context: Context): string {
  const dir = displayDir(context.deps.cwd, context.projectDir);
  const cleanUp =
    context.clone === null
      ? "delete it"
      : "remove everything there except .git, then run git reset --hard there";
  const base = context.projectComplete
    ? `Stopped. The project in ${dir} is complete, but it may not be connected to its repository. Run npx gato subfolder there.`
    : `Stopped. The partly created project is in ${dir}; ${cleanUp} before running create-gato-app again.`;
  return context.dockerStarted ? `${base}${DOCKER_HINT}` : base;
}

async function removeGitHooks(context: Context): Promise<void> {
  const { deps, hooksPathUnsetBeforeInstall } = context;
  const { repository } = context.project;
  if (repository === null || !hooksPathUnsetBeforeInstall) {
    return;
  }
  const { stdout } = await readHooksPath(deps, repository);
  if (stdout.trim() === `${repository.prefix}/.husky/_`) {
    await spawnQuiet(deps, repository.root, "git", [
      "config",
      "--local",
      "--unset",
      "core.hooksPath",
    ]);
  }
}

async function interruptedMessage(context: Context): Promise<string> {
  if (
    (!context.createdByRun && context.clone === null) ||
    context.dockerStarted ||
    context.projectComplete
  ) {
    return keptMessage(context);
  }
  try {
    await removeProject(context);
  } catch {
    return keptMessage(context);
  }
  await removeGitHooks(context);
  const dir = displayDir(context.deps.cwd, context.projectDir);
  return context.clone === null
    ? `Stopped. Removed the partly created ${dir}.`
    : `Stopped. Removed the partly created project from ${dir}; your repository and its files are as before.`;
}

export async function runWizard(
  deps: CliDeps,
  args: CreateCliArgs,
  kitDir: string,
  projectDir: string,
  createdByRun: boolean,
  project: WizardProject,
): Promise<number> {
  const context: Context = {
    deps,
    projectDir,
    project,
    createdByRun,
    clone: null,
    dockerStarted: false,
    projectComplete: false,
    hooksPathUnsetBeforeInstall: false,
  };
  try {
    return await setUp(context, args, kitDir);
  } catch (error) {
    if (!(error instanceof InterruptedError)) {
      throw error;
    }
    deps.error(await interruptedMessage(context));
    return INTERRUPTED_EXIT_CODE;
  }
}
