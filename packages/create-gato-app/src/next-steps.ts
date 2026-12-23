import { isAbsolute, relative } from "node:path";

export type OwnDatabase = "none" | "configured" | "unconfigured";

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
};

const SAFE_WORD = /^[A-Za-z0-9_./@%+=:,-]+$/;
// WHY: in PowerShell a bare "," builds an array, a leading "@" is splatting,
// and U+2018–U+201B count as single quotes, so they are doubled like "'".
const SAFE_WORD_WINDOWS = /^(?!@)[A-Za-z0-9_./\\@+=:-]+$/;
const POWERSHELL_SINGLE_QUOTES = /['\u2018\u2019\u201a\u201b]/g;
const ADMIN_EMAIL_PLACEHOLDER = "you@example.com";
const DATABASE_STEPS: Record<Exclude<OwnDatabase, "none">, string> = {
  configured: "Start your PostgreSQL (DATABASE_URL in .env), then:",
  unconfigured: "Point DATABASE_URL in .env to your PostgreSQL, then:",
};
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
  const flags = profiles
    .map((profile) => `--profile ${shellQuote(profile, platform)} `)
    .join("");
  return `docker compose ${flags}up -d`;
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

function databaseStep(outcome: Outcome, platform: NodeJS.Platform): string {
  if (outcome.ownDatabase === "none") {
    return composeUp(outcome.profiles, platform);
  }
  return DATABASE_STEPS[outcome.ownDatabase];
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
    steps.push(databaseStep(outcome, platform));
  }
  if (!outcome.migrated) {
    steps.push("npx prisma migrate dev --name init");
  }
  if (outcome.git && !outcome.committed) {
    steps.push(platform === "win32" ? MANUAL_COMMIT_WINDOWS : MANUAL_COMMIT);
  }
  if (!outcome.adminCreated) {
    const email =
      outcome.adminEmail === null
        ? ADMIN_EMAIL_PLACEHOLDER
        : shellQuote(outcome.adminEmail, platform);
    steps.push(`npm run admin:create -- --email ${email}`);
  }
  steps.push("npm run dev", openAppStep(outcome));
  if (outcome.mailpitUrl !== null) {
    steps.push(`Emails: ${outcome.mailpitUrl} (mailpit)`);
  }
  return steps;
}
