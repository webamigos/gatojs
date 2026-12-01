import type { TargetEnv } from "@gatojs/env";

const SEED_ALLOWED_TARGET_ENVS: readonly TargetEnv[] = [
  "local",
  "test",
  "e2e",
  "ci",
  "staging",
];

export function assertSeedAllowed(targetEnv: TargetEnv): void {
  if (!SEED_ALLOWED_TARGET_ENVS.includes(targetEnv)) {
    throw new Error(`seeding is not allowed in TARGET_ENV=${targetEnv}`);
  }
}
