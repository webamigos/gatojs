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
const ADMIN_EMAIL_PLACEHOLDER = "you@example.com";
const DATABASE_STEPS: Record<Exclude<OwnDatabase, "none">, string> = {
  configured: "Start your PostgreSQL (DATABASE_URL in .env), then:",
  unconfigured: "Point DATABASE_URL in .env to your PostgreSQL, then:",
};
export const MANUAL_COMMIT =
  'git add -A && git commit -m "chore: initial commit"';

export function shellQuote(value: string): string {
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

function composeUp(profiles: string[]): string {
  const flags = profiles
    .map((profile) => `--profile ${shellQuote(profile)} `)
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

function databaseStep(outcome: Outcome): string {
  if (outcome.ownDatabase === "none") {
    return composeUp(outcome.profiles);
  }
  return DATABASE_STEPS[outcome.ownDatabase];
}

export function nextSteps(outcome: Outcome): string[] {
  const steps: string[] = [];
  if (outcome.dir !== ".") {
    steps.push(`cd ${shellQuote(outcome.dir)}`);
  }
  if (!outcome.installed) {
    steps.push("npm install");
  }
  if (!outcome.dockerUp && !outcome.migrated) {
    steps.push(databaseStep(outcome));
  }
  if (!outcome.migrated) {
    steps.push("npx prisma migrate dev --name init");
  }
  if (outcome.git && !outcome.committed) {
    steps.push(MANUAL_COMMIT);
  }
  if (!outcome.adminCreated) {
    const email =
      outcome.adminEmail === null
        ? ADMIN_EMAIL_PLACEHOLDER
        : shellQuote(outcome.adminEmail);
    steps.push(`npm run admin:create -- --email ${email}`);
  }
  steps.push("npm run dev", openAppStep(outcome));
  if (outcome.mailpitUrl !== null) {
    steps.push(`Emails: ${outcome.mailpitUrl} (mailpit)`);
  }
  return steps;
}
