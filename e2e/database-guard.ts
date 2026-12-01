import type { TargetEnv } from "@gatojs/env";

const E2E_DATABASE_SUFFIX = "_e2e";
const E2E_TARGET_ENV: TargetEnv = "e2e";

export function databaseName(databaseUrl: string): string {
  try {
    return decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\//, ""));
  } catch {
    return "";
  }
}

export function assertE2eDatabase(
  databaseUrl: string,
  targetEnv: TargetEnv,
): void {
  const name = databaseName(databaseUrl);
  if (!name.endsWith(E2E_DATABASE_SUFFIX)) {
    throw new Error(
      `E2E resets the database, so its name must end with ${E2E_DATABASE_SUFFIX} (got: "${name}")`,
    );
  }
  if (targetEnv !== E2E_TARGET_ENV) {
    throw new Error(
      `E2E resets the database, so TARGET_ENV must be ${E2E_TARGET_ENV} (got: "${targetEnv}")`,
    );
  }
}
