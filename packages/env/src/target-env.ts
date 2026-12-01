import { z } from "zod";
import { blankAsUndefined } from "./fragments";

export const TARGET_ENVS = [
  "local",
  "test",
  "e2e",
  "ci",
  "staging",
  "production",
] as const;

export type TargetEnv = (typeof TARGET_ENVS)[number];

export const NODE_ENVS = ["development", "test", "production"] as const;

type NodeEnv = (typeof NODE_ENVS)[number];

const TARGET_ENV_DERIVED_FROM_NODE_ENV: Record<NodeEnv, TargetEnv> = {
  development: "local",
  test: "test",
  production: "production",
};

const UNKNOWN_TARGET_ENV_MESSAGE = `must be one of ${TARGET_ENVS.join(", ")}`;

export function nodeEnvField() {
  return z.enum(NODE_ENVS).default("development");
}

export function targetEnvField() {
  return blankAsUndefined(
    z
      .string()
      .transform((value) => value.trim().toLowerCase())
      .pipe(z.enum(TARGET_ENVS, { error: UNKNOWN_TARGET_ENV_MESSAGE }))
      .optional(),
  );
}

export function withResolvedTargetEnv<
  T extends { NODE_ENV: NodeEnv; TARGET_ENV?: TargetEnv | undefined },
>(value: T): Omit<T, "TARGET_ENV"> & { TARGET_ENV: TargetEnv } {
  return {
    ...value,
    TARGET_ENV:
      value.TARGET_ENV ?? TARGET_ENV_DERIVED_FROM_NODE_ENV[value.NODE_ENV],
  };
}

const targetEnvSourceSchema = z
  .object({ NODE_ENV: nodeEnvField(), TARGET_ENV: targetEnvField() })
  .transform(withResolvedTargetEnv);

export function resolveTargetEnv(
  source: Record<string, string | undefined>,
): TargetEnv {
  const result = targetEnvSourceSchema.safeParse(source);
  if (result.success) {
    return result.data.TARGET_ENV;
  }
  const [issue] = result.error.issues;
  throw new Error(`${issue.path.join(".")}: ${issue.message}`);
}

export function targetEnvOrUndefined(
  source: Record<string, unknown>,
): TargetEnv | undefined {
  const result = targetEnvSourceSchema.safeParse({
    NODE_ENV: source.NODE_ENV,
    TARGET_ENV: source.TARGET_ENV,
  });
  return result.success ? result.data.TARGET_ENV : undefined;
}

const TARGET_ENVS_REFUSING_EXAMPLE_VALUES: readonly TargetEnv[] = [
  "staging",
  "production",
];

export const EXAMPLE_VALUE_REFUSED_MESSAGE =
  "must not be the .env.example value in staging or production";

export function refusesExampleValues(
  targetEnv: TargetEnv | undefined,
): boolean {
  return (
    targetEnv !== undefined &&
    TARGET_ENVS_REFUSING_EXAMPLE_VALUES.includes(targetEnv)
  );
}
