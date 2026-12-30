import { isAbsolute, relative } from "node:path";
import type { IgnoredFiles } from "./ignored-files.js";

export type OwnDatabase = "none" | "configured" | "unconfigured";

export type RepositoryOutcome = {
  root: string;
  prefix: string;
  subfolder: "done" | "failed" | "unsupported";
  gitHooks: boolean;
  ignored: IgnoredFiles | null;
};

export type Outcome = {
  dir: string;
  git: boolean;
  installed: boolean;
  committed: boolean;
  dockerUp: boolean;
  profiles: string[];
  migrated: boolean;
  adminCreated: boolean;
  adminEmail: string | null;
  ownDatabase: OwnDatabase;
  adminPasswordFromEnv: boolean;
  appUrl: string;
  mailpitUrl: string | null;
  hasJobs: boolean;
  repository: RepositoryOutcome | null;
};

const SAFE_WORD = /^[A-Za-z0-9_./@%+=:,-]+$/;
// WHY: in PowerShell a bare "," builds an array, a leading "@" is splatting,
// and U+2018–U+201B count as single quotes, so they are doubled like "'".
const SAFE_WORD_WINDOWS = /^(?!@)[A-Za-z0-9_./\\@+=:-]+$/;
const POWERSHELL_SINGLE_QUOTES = /['\u2018\u2019\u201a\u201b]/g;
const ADMIN_EMAIL_PLACEHOLDER = "you@example.com";
const START_OWN_DATABASE =
  "Start your PostgreSQL (DATABASE_URL in .env), then:";
const WORKER_STEP = "The jobs worker, in a second terminal: npm run worker:dev";
export const MANUAL_COMMIT =
  'git add -A && git commit -m "chore: initial commit"';
const MANUAL_COMMIT_WINDOWS =
  'git add -A; git commit -m "chore: initial commit"';

export function shellQuote(
  value: string,
  platform: NodeJS.Platform = process.platform,
): string {
  if (platform === "win32") {
    if (SAFE_WORD_WINDOWS.test(value)) {
      return value;
    }
    return `'${value.replace(POWERSHELL_SINGLE_QUOTES, (quote) => quote + quote)}'`;
  }
  if (SAFE_WORD.test(value)) {
    return value;
  }
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function displayDir(cwd: string, projectDir: string): string {
  const path = relative(cwd, projectDir);
  if (path === "") {
    return ".";
  }
  return path.startsWith("..") || isAbsolute(path) ? projectDir : path;
}

function composeUp(profiles: string[], platform: NodeJS.Platform): string {
  const start = "docker compose up -d --wait";
  if (profiles.length === 0) {
    return start;
  }
  const flags = profiles
    .map((profile) => `--profile ${shellQuote(profile, platform)} `)
    .join("");
  // WHY: --wait exits 1 when the one-shot minio-init container of a profile has already finished.
  const separator = platform === "win32" ? "; " : " && ";
  return `${start}${separator}docker compose ${flags}up -d`;
}

function openAppStep(outcome: Outcome): string {
  if (!outcome.adminCreated || outcome.adminEmail === null) {
    return `Open ${outcome.appUrl}`;
  }
  if (outcome.adminPasswordFromEnv) {
    return `Open ${outcome.appUrl} and sign in as ${outcome.adminEmail} with the ADMIN_PASSWORD you set.`;
  }
  return `Open ${outcome.appUrl} and sign in as ${outcome.adminEmail} (the password is printed above)`;
}

function withoutDockerStep(hasJobs: boolean): string {
  return hasJobs
    ? "Your own PostgreSQL and Redis instead: set DATABASE_URL and REDIS_URL in .env, and leave out docker compose."
    : "Your own PostgreSQL instead: set DATABASE_URL in .env, and leave out docker compose.";
}

function databaseSteps(outcome: Outcome, platform: NodeJS.Platform): string[] {
  if (outcome.ownDatabase === "configured") {
    return [START_OWN_DATABASE];
  }
  const start = composeUp(outcome.profiles, platform);
  return outcome.ownDatabase === "unconfigured"
    ? [start, withoutDockerStep(outcome.hasJobs)]
    : [start];
}

function ignoredFilesStep({ count, path, rule }: IgnoredFiles): string {
  const files =
    count === 1
      ? "1 file of the project is"
      : `${count} files of the project are`;
  return `${files} ignored by git, for example ${path} (${rule}). Change that rule before you commit, or the project is incomplete for everybody else.`;
}

function repositorySteps({
  root,
  prefix,
  subfolder,
  gitHooks,
  ignored,
}: RepositoryOutcome): string[] {
  const steps: string[] = [];
  if (subfolder === "failed") {
    steps.push("npx gato subfolder");
  }
  if (ignored !== null) {
    steps.push(ignoredFilesStep(ignored));
  }
  steps.push(
    `The project is in ${prefix}/ of the repository at ${root}. Review and commit it there.`,
  );
  if (subfolder === "done") {
    steps.push(
      `Agent sessions started in ${root} need the hooks of the project: npx gato subfolder prints them for ${root}/.claude/settings.json.`,
    );
  }
  if (gitHooks) {
    steps.push(
      `The git hooks of the project now run for every commit in ${root}. To turn them off: git config --unset core.hooksPath.`,
    );
  }
  return steps;
}

export function nextSteps(
  outcome: Outcome,
  platform: NodeJS.Platform = process.platform,
): string[] {
  const steps: string[] = [];
  if (outcome.dir !== ".") {
    steps.push(`cd ${shellQuote(outcome.dir, platform)}`);
  }
  if (!outcome.installed) {
    steps.push("npm install");
  }
  if (!outcome.dockerUp && !outcome.migrated) {
    steps.push(...databaseSteps(outcome, platform));
  }
  if (!outcome.migrated) {
    steps.push("npx prisma migrate dev --name init");
  }
  if (outcome.repository !== null) {
    steps.push(...repositorySteps(outcome.repository));
  } else if (outcome.git && !outcome.committed) {
    steps.push(platform === "win32" ? MANUAL_COMMIT_WINDOWS : MANUAL_COMMIT);
  }
  if (!outcome.adminCreated) {
    const email =
      outcome.adminEmail === null
        ? ADMIN_EMAIL_PLACEHOLDER
        : shellQuote(outcome.adminEmail, platform);
    steps.push(`npm run admin:create -- --email ${email}`);
  }
  steps.push("npm run dev");
  if (outcome.hasJobs) {
    steps.push(WORKER_STEP);
  }
  steps.push(openAppStep(outcome));
  if (outcome.mailpitUrl !== null) {
    steps.push(`Emails: ${outcome.mailpitUrl} (mailpit)`);
  }
  return steps;
}
