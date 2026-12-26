import { existsSync } from "node:fs";
import { join } from "node:path";

type Env = Record<string, string | undefined>;

const ENV_FILES = [".env", ".env.local"];
const MISSING_ENV_FILE =
  "There is no .env file. Run npm run dev:local (it creates .env and starts the database and the app), or copy .env.example to .env.";

function hasDatabaseUrl(env: Env): boolean {
  return env.DATABASE_URL !== undefined && env.DATABASE_URL.trim() !== "";
}

export function missingEnvFileHint(root: string, env: Env): string | null {
  const hasEnvFile = ENV_FILES.some((file) => existsSync(join(root, file)));
  return hasEnvFile || hasDatabaseUrl(env) ? null : MISSING_ENV_FILE;
}

// WHY: without a connection string the PostgreSQL client falls back to PGHOST or localhost:5432,
// which can be the database of another project.
export function requireDatabaseUrl(env: Env): void {
  if (!hasDatabaseUrl(env)) {
    throw new Error("DATABASE_URL is not set, so no database was contacted.");
  }
}
