/* eslint-disable no-console -- a command-line script: the console is its output */
import { createRequire } from "node:module";
import { buildCheckMode } from "@/shared/lib/env-check/build-check-mode";

type LoadEnvConfig = (
  dir: string,
  dev: boolean,
  log: { info: () => void; error: (...args: unknown[]) => void },
) => unknown;

// WHY: @next/env is a dependency of next, not of the project, so strict installs find it only from next.
function loadEnvFiles(): unknown[][] {
  const require = createRequire(import.meta.url);
  const requireFromNext = createRequire(require.resolve("next/package.json"));
  const { loadEnvConfig } = requireFromNext("@next/env") as {
    loadEnvConfig: LoadEnvConfig;
  };
  const errors: unknown[][] = [];
  loadEnvConfig(process.cwd(), false, {
    info: () => undefined,
    error: (...args) => errors.push(args),
  });
  return errors;
}

async function main(): Promise<number> {
  const loadErrors = loadEnvFiles();
  const mode = buildCheckMode(process.env.GATO_BUILD_ENV_CHECK);
  if (mode === "off") {
    return 0;
  }
  for (const loadError of loadErrors) {
    console.error(...loadError);
  }
  if (mode === null) {
    console.error("GATO_BUILD_ENV_CHECK must be true, strict or false");
    return 1;
  }
  const { processStartupIo } = await import("@gatojs/env");
  const { startupCheckInput } =
    await import("@/shared/lib/env-check/startup-check-input");
  const { verifyAtBuild } =
    await import("@/shared/lib/env-check/verify-at-build");
  verifyAtBuild(startupCheckInput(process.env, processStartupIo), mode);
  return 0;
}

// WHY: a module can read a variable while it loads, and the text of its error can hold the value.
function describeWithoutMessage(error: unknown): string {
  if (!(error instanceof Error)) {
    return "a value that is not an Error";
  }
  const { name, message, stack = "" } = error;
  const messageStart = stack.indexOf(message);
  const afterMessage =
    messageStart === -1 ? "" : stack.slice(messageStart + message.length);
  const frames = afterMessage.match(/^ {4}at .*$/gm) ?? [];
  return [name, ...frames].join("\n");
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(
      `The build environment check could not run: ${describeWithoutMessage(error)}`,
    );
    console.error(
      "The error text is hidden because it can contain a value. Set GATO_BUILD_ENV_CHECK=false to see it from the build itself.",
    );
    process.exit(1);
  },
);
