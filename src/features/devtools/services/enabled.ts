import { targetEnvOrUndefined } from "@gatojs/env";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { envSchema } from "../env";

export function isDevtoolsEnabled(): boolean {
  if (process.env.NODE_ENV !== "development") {
    return false;
  }
  if (!isModuleEnabled("devtools")) {
    return false;
  }
  const targetEnv = targetEnvOrUndefined(process.env);
  const parsed = envSchema.safeParse(process.env);
  if (
    targetEnv === undefined ||
    targetEnv === "production" ||
    !parsed.success
  ) {
    return false;
  }
  return parsed.data.GATO_DEVTOOLS ?? targetEnv === "local";
}
