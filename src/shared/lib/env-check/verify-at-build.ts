import {
  checkBuildEnv,
  formatEnvReport,
  formatMissingEnvReport,
  verifyEnvOnStartup,
} from "@gatojs/env";
import {
  verifyAuthAtBuild,
  verifyAuthOnStartup,
  type AuthStartupCheckInput,
} from "@/shared/lib/auth/auth-startup-checks";

type EnabledMode = "tolerant" | "strict";

function runChecks(input: AuthStartupCheckInput, mode: EnabledMode): void {
  const { source, io, moduleSchemas, options } = input;
  const { invalid, missing } = checkBuildEnv(source, moduleSchemas, options);
  if (mode === "strict" || missing.length === 0) {
    verifyEnvOnStartup(source, io, moduleSchemas, options);
    verifyAuthOnStartup(input);
    return;
  }
  io.warn(formatMissingEnvReport(missing));
  if (invalid.length > 0) {
    io.error(formatEnvReport(invalid));
    io.exit(1);
    return;
  }
  verifyAuthAtBuild(input);
}

export function verifyAtBuild(
  input: AuthStartupCheckInput,
  mode: EnabledMode,
): void {
  const source = {
    ...input.source,
    NODE_ENV: "production",
    NEXT_PHASE: undefined,
  };
  try {
    runChecks({ ...input, source }, mode);
  } catch (error) {
    // WHY: the text of a thrown error can hold the value of a variable.
    const thrown =
      error instanceof Error ? error.name : "a value that is not an Error";
    input.io.error(
      `The build environment check failed: a rule threw ${thrown}`,
    );
    input.io.exit(1);
  }
}
