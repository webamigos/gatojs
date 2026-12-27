import { chmod, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { CreateCliArgs } from "./args.js";
import type { CliDeps } from "./cli.js";
import {
  appPublishedPort,
  busyPortsReport,
  movedPortsReport,
  portAssignments,
  portSettings,
  publishedPorts,
  suggestFreePort,
  type PublishedPort,
} from "./compose-ports.js";
import { gatoCreateCommand } from "./delegate.js";
import {
  randomSuffix,
  setEnvValues,
  SUFFIX_LENGTH,
  wizardEnvValues,
} from "./env-file.js";
import type { SpawnResult } from "./source-download.js";
import { readSourceModules } from "./source-modules.js";
import {
  displayDir,
  nextSteps,
  shellQuote,
  type Outcome,
  type OwnDatabase,
} from "./next-steps.js";
import { untranslatedLocalesNote } from "./locale-code.js";
import {
  collectAnswers,
  DEFAULT_REDIS_URL,
  type Answers,
} from "./questions.js";
import { InterruptedError } from "./ui.js";

const OUTPUT_TAIL_LINES = 40;
const ENV_LINE = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/;
const S3_PROFILE = "s3";
const DEFAULT_APP_URL = "http://localhost:3000";
const DEFAULT_MAILPIT_UI_PORT = "8025";
const JOBS_MODULE = "jobs";
export const INTERRUPTED_EXIT_CODE = 130;

type Context = {
  deps: CliDeps;
  projectDir: string;
  dockerStarted: boolean;
};

function tail(result: SpawnResult): string {
  const output = `${result.stderr}\n${result.stdout}`.trim();
  return output.split("\n").slice(-OUTPUT_TAIL_LINES).join("\n");
}

async function spawnQuiet(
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

function envEntries(text: string): Record<string, string> {
  const entries: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = ENV_LINE.exec(line);
    if (match) {
      entries[match[1] as string] = match[2] as string;
    }
  }
  return entries;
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
      slug: basename(context.projectDir),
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

async function busyPorts(
  deps: CliDeps,
  ports: PublishedPort[],
): Promise<PublishedPort[]> {
  const busy: PublishedPort[] = [];
  for (const port of ports) {
    if (await deps.isPortBusy(port.port)) {
      busy.push(port);
    }
  }
  return busy;
}

async function freePorts(
  deps: CliDeps,
  busy: PublishedPort[],
  ports: PublishedPort[],
): Promise<Map<number, number | null>> {
  const taken = ports.map((port) => port.port);
  const free = new Map<number, number | null>();
  for (const { port } of busy) {
    const suggestion = await suggestFreePort(port, deps.isPortBusy, taken);
    free.set(port, suggestion);
    if (suggestion !== null) {
      taken.push(suggestion);
    }
  }
  return free;
}

async function movePorts(
  context: Context,
  envText: string,
  ports: PublishedPort[],
): Promise<boolean> {
  const { deps } = context;
  const busy = await busyPorts(deps, ports);
  if (busy.length === 0) {
    return true;
  }
  const free = await freePorts(deps, busy, ports);
  const input = { busy, free, envText, shellEnv: deps.env };
  const { values, unresolved } = portAssignments(input);
  if (unresolved.length > 0) {
    deps.error(
      busyPortsReport(busy, portSettings({ busy, free, envText })).join("\n"),
    );
    return false;
  }
  await writeEnv(context, setEnvValues(envText, values));
  for (const line of movedPortsReport(input)) {
    deps.ui.info(line);
  }
  return true;
}

function appPortOf(context: Context, envText: string): PublishedPort {
  return appPublishedPort({ ...envEntries(envText), ...context.deps.env });
}

async function startDocker(
  context: Context,
  envText: string,
  profiles: string[],
): Promise<boolean> {
  const { deps, projectDir } = context;
  const compose = await readFile(
    join(projectDir, "docker-compose.yml"),
    "utf8",
  );
  const ports = [
    appPortOf(context, envText),
    ...publishedPorts(compose, {
      profiles,
      env: { ...envEntries(envText), ...deps.env },
    }),
  ];
  if (!(await movePorts(context, envText, ports))) {
    return false;
  }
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

async function install(context: Context): Promise<boolean> {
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

function jobsWithoutRedis(answers: Answers): boolean {
  return (
    answers.database.kind === "own" &&
    answers.modules.includes(JOBS_MODULE) &&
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
  const dockerAvailable = await checkDockerBeforeQuestions(deps, args);
  const shippedLocales = await readShippedLocales(kitDir);
  const answers = await collectAnswers({
    args,
    slug: basename(projectDir),
    modules: await readSourceModules(kitDir),
    shippedLocales,
    prompter: deps.prompter,
    dockerAvailable,
  });
  const localesNote = untranslatedLocalesNote(answers.locales, shippedLocales);
  if (localesNote !== null) {
    deps.ui.info(localesNote);
  }
  await assemble(context, args, kitDir, answers);
  const envText = await writeWizardEnv(context, answers);
  const version = await gatoVersionOf(projectDir);
  const profiles = profilesFor(answers);
  const outcome: Outcome = {
    dir: displayDir(deps.cwd, projectDir),
    git: args.git,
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
  };
  const ownDatabase = answers.database.kind === "own";
  if (jobsWithoutRedis(answers)) {
    deps.ui.warn(
      `The jobs worker needs Redis: set REDIS_URL in .env (now ${DEFAULT_REDIS_URL}).`,
    );
  }
  let failed = false;
  if (answers.setup && !ownDatabase) {
    outcome.dockerUp = await startDocker(context, envText, profiles);
    failed = !outcome.dockerUp;
  } else {
    failed = !(await movePorts(context, envText, [
      appPortOf(context, envText),
    ]));
  }
  if (args.git) {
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
  const base = `Stopped. The partly created project is in ${displayDir(context.deps.cwd, context.projectDir)}; delete it before running create-gato-app again.`;
  return context.dockerStarted ? `${base}${DOCKER_HINT}` : base;
}

async function interruptedMessage(
  context: Context,
  createdByRun: boolean,
): Promise<string> {
  if (!createdByRun || context.dockerStarted) {
    return keptMessage(context);
  }
  try {
    await context.deps.removeDir(context.projectDir);
  } catch {
    return keptMessage(context);
  }
  return `Stopped. Removed the partly created ${displayDir(context.deps.cwd, context.projectDir)}.`;
}

export async function runWizard(
  deps: CliDeps,
  args: CreateCliArgs,
  kitDir: string,
  projectDir: string,
  createdByRun: boolean,
): Promise<number> {
  const context: Context = { deps, projectDir, dockerStarted: false };
  try {
    return await setUp(context, args, kitDir);
  } catch (error) {
    if (!(error instanceof InterruptedError)) {
      throw error;
    }
    deps.error(await interruptedMessage(context, createdByRun));
    return INTERRUPTED_EXIT_CODE;
  }
}
