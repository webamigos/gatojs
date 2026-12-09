import { blankAsUndefined, flag } from "@gatojs/env";
import { z } from "zod";

export interface DevtoolsEnv {
  GATO_DEVTOOLS: boolean | undefined;
  GATO_DEVTOOLS_SQL_PARAMS: boolean;
}

const devtoolsSwitch = blankAsUndefined(
  z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(["true", "false"], { error: "must be one of true, false" }))
    .transform((value) => value === "true")
    .optional(),
);

export const envSchema: z.ZodType<DevtoolsEnv> = z
  .object({
    GATO_DEVTOOLS: devtoolsSwitch,
    GATO_DEVTOOLS_SQL_PARAMS: flag(),
  })
  .transform((value): DevtoolsEnv => ({
    GATO_DEVTOOLS: value.GATO_DEVTOOLS,
    GATO_DEVTOOLS_SQL_PARAMS: value.GATO_DEVTOOLS_SQL_PARAMS,
  }));

export function readDevtoolsEnv(
  source: Record<string, string | undefined> = process.env,
): DevtoolsEnv {
  return envSchema.parse(source);
}
