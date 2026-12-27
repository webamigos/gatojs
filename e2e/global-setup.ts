import { execFileSync } from "node:child_process";
import { resolveTargetEnv } from "@gatojs/env";
import { assertE2eDatabase } from "./database-guard";
import { appEnv, E2E_ADMIN, E2E_PORTS } from "./env";
import { clearMailbox } from "./helpers";
import { hasMigrations } from "./migrations";

function commandEnv(env: Record<string, string>): NodeJS.ProcessEnv {
  return { ...process.env, ...env };
}

function purgeJobQueues(env: Record<string, string>): void {
  execFileSync("npm", ["run", "--if-present", "jobs:purge", "--", "--yes"], {
    stdio: "inherit",
    env: commandEnv(env),
  });
}

function run(args: string[], env: Record<string, string>): void {
  execFileSync("npx", args, { stdio: "inherit", env: commandEnv(env) });
}

export default async function globalSetup(): Promise<void> {
  const env = appEnv({
    port: E2E_PORTS.core,
    multiOrg: false,
    publicSignup: false,
  });
  assertE2eDatabase(env.DATABASE_URL, resolveTargetEnv(commandEnv(env)));

  run(
    hasMigrations("prisma/migrations")
      ? ["prisma", "migrate", "reset", "--force"]
      : ["prisma", "db", "push", "--force-reset"],
    env,
  );
  const fixtureSchema = process.env.E2E_PRISMA_SCHEMA;
  if (fixtureSchema) {
    run(["prisma", "db", "push", "--schema", fixtureSchema], env);
  }
  purgeJobQueues(env);
  run(
    [
      "tsx",
      "scripts/admin-create.ts",
      "--email",
      E2E_ADMIN.email,
      "--password",
      E2E_ADMIN.password,
      "--name",
      "Admin",
      "--yes",
    ],
    { ...env, TZ: "UTC" },
  );
  await clearMailbox();
}
