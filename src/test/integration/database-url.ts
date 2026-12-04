import type { TargetEnv } from "@gatojs/env";
import { readServicePortEnv, servicePorts } from "../service-ports";

export const TEST_DATABASE_SUFFIX = "_test";

const INTEGRATION_TARGET_ENVS: readonly TargetEnv[] = ["test", "ci"];

export function defaultIntegrationDatabaseUrl(dbPort: number): string {
  return `postgresql://postgres:postgres@localhost:${dbPort}/gato_project_test`;
}

export function integrationDatabaseUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  return (
    env.INTEGRATION_DATABASE_URL ??
    defaultIntegrationDatabaseUrl(servicePorts(readServicePortEnv({ env })).db)
  );
}

export function assertTestDatabase(databaseUrl: string): string {
  const name = decodeURIComponent(
    new URL(databaseUrl).pathname.replace(/^\//, ""),
  );
  if (!name.endsWith(TEST_DATABASE_SUFFIX)) {
    throw new Error(
      `Integration tests wipe the database, so its name must end with ${TEST_DATABASE_SUFFIX} (got: "${name}")`,
    );
  }
  return name;
}

export function assertIntegrationTargetEnv(targetEnv: TargetEnv): void {
  if (!INTEGRATION_TARGET_ENVS.includes(targetEnv)) {
    throw new Error(
      `Integration tests wipe the database, so TARGET_ENV must be ${INTEGRATION_TARGET_ENVS.join(" or ")} (got: "${targetEnv}")`,
    );
  }
}
