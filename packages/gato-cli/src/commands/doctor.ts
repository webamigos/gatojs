import { existsSync } from "node:fs";
import { readdir, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import {
  agentsReport,
  INVALID_SETTINGS_JSON,
  type AgentsDoctorInput,
} from "../doctor/agents.js";
import { checkGatoFiles } from "../doctor/files.js";
import type { GatoFilesReport } from "../doctor/files.js";
import { flagsDoctorLines } from "../doctor/flags.js";
import { declaresSchedules, jobsDoctorLines } from "../doctor/jobs.js";
import type { JobsDoctorInput } from "../doctor/jobs.js";
import { probeJobsRedis } from "../doctor/jobs-probe.js";
import { localCliLines } from "../doctor/local-cli.js";
import { FILE_PROTECTION_MODE } from "../doctor/mode.js";
import { repositoryLayoutReport } from "../doctor/repository-layout.js";
import type { FileProtectionMode } from "../doctor/mode.js";
import { assertCoreSatisfies } from "../manifest/core-range.js";
import type { GatoState } from "../manifest/schema.js";
import { readState } from "../manifest/state.js";
import { execGit, repositoryLocation, type GitRunner } from "../process/git.js";
import {
  agentSkillNames,
  AGENT_SKILLS_DIR,
  CLAUDE_SKILLS_DIR,
} from "../skills/links.js";
import { insideProject, lstatIfExists } from "./remove.js";

// WHY: mirrors TARGET_ENVS and the NODE_ENV derivation in @gatojs/env (packages/env/src/target-env.ts);
// that package ships TypeScript sources only, so the bundled CLI keeps its own copy.
const TARGET_ENVS = [
  "local",
  "test",
  "e2e",
  "ci",
  "staging",
  "production",
] as const;

const TARGET_ENV_DERIVED_FROM_NODE_ENV: ReadonlyMap<
  string | undefined,
  string
> = new Map([
  ["test", "test"],
  ["production", "production"],
]);

type ProcessEnv = Record<string, string | undefined>;

function derivedTargetEnv(nodeEnv: string | undefined): string {
  return TARGET_ENV_DERIVED_FROM_NODE_ENV.get(nodeEnv) ?? "local";
}

export function targetEnvReportLine(env: ProcessEnv): string {
  const explicit = env.TARGET_ENV?.trim().toLowerCase() ?? "";
  if (explicit === "") {
    return `TARGET_ENV: ${derivedTargetEnv(env.NODE_ENV)} (derived from NODE_ENV)`;
  }
  if (!(TARGET_ENVS as readonly string[]).includes(explicit)) {
    return `TARGET_ENV: invalid "${explicit}" (one of ${TARGET_ENVS.join(", ")})`;
  }
  return `TARGET_ENV: ${explicit}`;
}

export type DoctorFilesSettings = { mode: FileProtectionMode; cli: string };

function nextSteps(path: string, cli: string): string[] {
  return [
    `    revert: ${cli} eject --undo ${path} (or git checkout HEAD -- ${path})`,
    `    keep the change: ${cli} eject ${path} --reason "<why>"`,
  ];
}

function ejectedLine(entry: GatoFilesReport["ejected"][number]): string {
  const state = entry.unchanged ? "unchanged" : "changed";
  return `  ejected   ${entry.path} (${state}): ${entry.reason}`;
}

export function doctorFilesReport(
  report: GatoFilesReport,
  { mode, cli }: DoctorFilesSettings,
): { exitCode: 0 | 1; lines: string[] } {
  const problems =
    report.modified.length + report.deleted.length + report.staleEjected.length;
  const lines = [
    ...report.modified.flatMap((path) => [
      `  modified  ${path}`,
      ...nextSteps(path, cli),
    ]),
    ...report.deleted.flatMap((path) => [
      `  deleted   ${path}`,
      ...nextSteps(path, cli),
    ]),
    ...report.ejected.map(ejectedLine),
    ...report.staleEjected.map(
      (path) =>
        `  stale     ${path}: no longer a GatoJS file; remove it from ejected in .gato/state.json`,
    ),
  ];
  if (lines.length === 0) {
    return { exitCode: 0, lines: ["GatoJS files: no changes"] };
  }
  const footer =
    problems === 0
      ? []
      : [
          "Before changing a GatoJS file, look for an extension point in EXTENSION_POINTS.md (when present).",
        ];
  const warning =
    mode === "warn" && problems > 0
      ? [
          "This is a warning for now; a later GatoJS release makes verify fail on these files.",
        ]
      : [];
  return {
    exitCode: mode === "block" && problems > 0 ? 1 : 0,
    lines: ["GatoJS files:", ...lines, ...footer, ...warning],
  };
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

function coreRangeMismatches(state: GatoState): string[] {
  const installed = state.modules.core?.version;
  if (installed === undefined) {
    return [];
  }
  const entries = [
    ...Object.values(state.modules),
    ...Object.values(state.projectModules),
  ];
  return entries.flatMap(({ manifest }) => {
    try {
      assertCoreSatisfies([manifest], installed);
      return [];
    } catch (error) {
      return [`  ${(error as Error).message}`];
    }
  });
}

export async function doctorFiles(options: {
  projectDir: string;
  mode?: FileProtectionMode;
  cli: string;
  log: (line: string) => void;
  env?: ProcessEnv;
  runGit?: GitRunner;
}): Promise<{ exitCode: 0 | 1 }> {
  const { projectDir } = options;
  const state = await readState(projectDir);
  const report = await checkGatoFiles({
    state,
    readProject: async (path) =>
      readIfExists(await insideProject(projectDir, path)),
  });
  const { exitCode, lines } = doctorFilesReport(report, {
    mode: options.mode ?? FILE_PROTECTION_MODE,
    cli: options.cli,
  });
  const coreMismatches = coreRangeMismatches(state);
  options.log(targetEnvReportLine(options.env ?? process.env));
  const layout = await repositoryLayoutReport({
    projectDir,
    runGit: options.runGit ?? execGit,
  });
  lines.forEach((line) => options.log(line));
  coreMismatches.forEach((line) => options.log(line));
  layout.lines.forEach((line) => options.log(line));
  const failed =
    exitCode === 1 || coreMismatches.length > 0 || layout.exitCode === 1;
  return { exitCode: failed ? 1 : 0 };
}

type JobsProbe = typeof probeJobsRedis;
// WHY: vitest's untyped vi.fn() is a callable-or-constructable union; tests pass it as the probe.
type ConstructableProbe = new (...args: never[]) => unknown;

const SCHEDULE_CONFIG_FILE = "src/gato.config.ts";
const FEATURES_DIR = "src/features";
const FEATURE_JOBS_FILE = "jobs.ts";
const FEATURE_FLAGS_FILE = "flags.ts";

function nonBlank(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === "" ? undefined : trimmed;
}

function unquote(value: string): string {
  const quoted =
    value.length >= 2 &&
    (value[0] === '"' || value[0] === "'") &&
    value.endsWith(value[0]);
  return quoted ? value.slice(1, -1) : value;
}

function dotenvValue(source: string, key: string): string | undefined {
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^export\s+/, "");
    const separator = line.indexOf("=");
    if (!line.startsWith("#") && separator > 0) {
      if (line.slice(0, separator).trim() === key) {
        return nonBlank(unquote(line.slice(separator + 1).trim()));
      }
    }
  }
  return undefined;
}

async function readDirNames(path: string): Promise<string[]> {
  try {
    return await readdir(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

async function scheduleFilesOf(projectDir: string): Promise<string[]> {
  const features = await readDirNames(join(projectDir, FEATURES_DIR));
  const candidates = [
    SCHEDULE_CONFIG_FILE,
    ...features.map((name) => `${FEATURES_DIR}/${name}/${FEATURE_JOBS_FILE}`),
  ];
  const declaring: string[] = [];
  for (const path of candidates) {
    const source = await readIfExists(join(projectDir, path));
    if (source !== null && declaresSchedules(source.toString("utf8"))) {
      declaring.push(path);
    }
  }
  return declaring.sort();
}

export async function doctorJobs(options: {
  projectDir: string;
  log: (line: string) => void;
  env?: ProcessEnv;
  now?: number;
  probe?: JobsProbe | ConstructableProbe;
}): Promise<{ exitCode: 0 }> {
  const { projectDir } = options;
  const env = options.env ?? process.env;
  const now = options.now ?? Date.now();
  const probe = (options.probe ?? probeJobsRedis) as JobsProbe;
  const state = await readState(projectDir);
  const jobsInstalled = state.modules.jobs !== undefined;
  const scheduleFiles = await scheduleFilesOf(projectDir);
  const dotenv = await readIfExists(join(projectDir, ".env"));
  const fromDotenv = (key: string): string | undefined =>
    dotenv === null ? undefined : dotenvValue(dotenv.toString("utf8"), key);
  const variable = (key: string): string | undefined =>
    nonBlank(env[key]) ?? fromDotenv(key);
  const redisUrl = variable("REDIS_URL");
  const prefix = variable("JOBS_PREFIX") ?? state.project.slug;
  let redis: JobsDoctorInput["redis"] = { status: "skipped" };
  if (jobsInstalled && redisUrl !== undefined) {
    const password =
      redisUrl === fromDotenv("REDIS_URL")
        ? variable("REDIS_PASSWORD")
        : nonBlank(env.REDIS_PASSWORD);
    redis = await probe({
      projectDir,
      redisUrl,
      prefix,
      now,
      ...(password === undefined ? {} : { password }),
    });
  }
  const lines = jobsDoctorLines({
    jobsInstalled,
    scheduleFiles,
    redisUrl,
    prefix,
    redis,
    now,
  });
  const reported =
    !jobsInstalled && scheduleFiles.length === 0
      ? ["jobs: nothing to check"]
      : lines;
  reported.forEach((line) => options.log(line));
  return { exitCode: 0 };
}

export async function doctorJobsHint(options: {
  projectDir: string;
  cli: string;
  log: (line: string) => void;
}): Promise<void> {
  const { modules } = await readState(options.projectDir);
  if (modules.jobs !== undefined) {
    options.log(
      `Run ${options.cli} doctor --jobs to check the worker and Redis.`,
    );
  }
}

function localDay(): string {
  const now = new Date();
  const twoDigits = (part: number) => String(part).padStart(2, "0");
  return `${now.getFullYear()}-${twoDigits(now.getMonth() + 1)}-${twoDigits(now.getDate())}`;
}

export async function doctorFlags({
  projectDir,
  log,
  today = localDay(),
}: {
  projectDir: string;
  log: (line: string) => void;
  today?: string;
}): Promise<void> {
  const { modules } = await readState(projectDir);
  if (modules["feature-flags"] === undefined) {
    return;
  }
  const features = await readDirNames(join(projectDir, FEATURES_DIR));
  const files: { path: string; source: string }[] = [];
  for (const name of [...features].sort()) {
    const path = `${FEATURES_DIR}/${name}/${FEATURE_FLAGS_FILE}`;
    const source = await readIfExists(join(projectDir, path));
    if (source !== null) {
      files.push({ path, source: source.toString("utf8") });
    }
  }
  flagsDoctorLines({ today, files }).forEach((line) => log(line));
}

async function readProjectFile(
  projectDir: string,
  path: string,
): Promise<Buffer | null> {
  return readIfExists(await insideProject(projectDir, path));
}

async function linkedSkillNames(
  projectDir: string,
  names: string[],
): Promise<string[]> {
  const linked: string[] = [];
  for (const name of names) {
    const link = await insideProject(
      projectDir,
      `${CLAUDE_SKILLS_DIR}/${name}`,
    );
    const target = await insideProject(
      projectDir,
      `${AGENT_SKILLS_DIR}/${name}`,
    );
    const entry = await lstatIfExists(link);
    if (entry?.isSymbolicLink()) {
      try {
        if ((await realpath(link)) === (await realpath(target))) {
          linked.push(name);
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          throw error;
        }
      }
    }
  }
  return linked;
}

function parseSettings(source: Buffer | null): unknown {
  if (source === null) {
    return null;
  }
  try {
    return JSON.parse(source.toString("utf8"));
  } catch {
    return INVALID_SETTINGS_JSON;
  }
}

async function repositoryOf(
  projectDir: string,
  runGit: GitRunner,
): Promise<AgentsDoctorInput["repository"]> {
  const location = await repositoryLocation(projectDir, runGit);
  if (location === null || location.prefix === "") {
    return null;
  }
  return {
    prefix: location.prefix,
    rootSettings: parseSettings(
      await readIfExists(join(location.root, ".claude/settings.json")),
    ),
  };
}

export async function doctorAgents(options: {
  projectDir: string;
  log: (line: string) => void;
  runGit?: GitRunner;
}): Promise<{ exitCode: 0 | 1 }> {
  const { projectDir } = options;
  const phase = await readProjectFile(projectDir, ".gato/phase");
  const settings = await readProjectFile(projectDir, ".claude/settings.json");
  const agentsMd = await readProjectFile(projectDir, "AGENTS.md");
  const skillDirs =
    (await agentSkillNames(
      await insideProject(projectDir, AGENT_SKILLS_DIR),
    )) ?? [];
  const skillLinks = await linkedSkillNames(projectDir, skillDirs);
  const { exitCode, lines } = agentsReport({
    phase: phase === null ? null : phase.toString("utf8").trim(),
    settings: parseSettings(settings),
    skillDirs,
    skillLinks,
    agentsMdBytes: agentsMd === null ? null : agentsMd.byteLength,
    repository: await repositoryOf(projectDir, options.runGit ?? execGit),
  });
  lines.forEach((line) => options.log(line));
  return { exitCode };
}

export async function doctorLocalCli(options: {
  projectDir: string;
  log: (line: string) => void;
}): Promise<void> {
  const { projectDir } = options;
  const packageJson = await readIfExists(join(projectDir, "package.json"));
  localCliLines({
    packageJson: packageJson === null ? null : packageJson.toString("utf8"),
    binInstalled: existsSync(join(projectDir, "node_modules/.bin/gato")),
    workspaceCli: existsSync(
      join(projectDir, "packages/gato-cli/package.json"),
    ),
  }).forEach((line) => options.log(line));
}
