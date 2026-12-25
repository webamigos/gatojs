import path from "node:path";

export type Variant = { name: string; modules: string[] };

export type Outcome =
  { ok: true } | { ok: false; step: string; log: string; directory: string };

type VerifyOptions = {
  run: (variant: Variant) => Promise<Outcome>;
  log: (line: string) => void;
};

const CORE = "core";
const DEFAULT_VARIANTS = [CORE, "jobs"];
const MODULE_NAME = /^[a-z][a-z0-9-]*$/;
const PLAIN_COMMAND = /^[\w@:./= -]+$/;
const VARIANTS_AT_ONCE = 2;
const DROPPED_VARIABLE = /^(npm_|GIT_|NODE_ENV$)/;

function parseVariant(argument: string): Variant {
  if (argument === CORE) {
    return { name: CORE, modules: [] };
  }
  const modules = argument.split("+");
  const isValid =
    modules.every((name) => MODULE_NAME.test(name) && name !== CORE) &&
    new Set(modules).size === modules.length;
  if (!isValid) {
    throw new Error(
      `"${argument}" is not a variant: use core, or module names joined with +, each once (jobs+audit-logs)`,
    );
  }
  return { name: argument, modules };
}

export function parseVariants(args: readonly string[]): Variant[] {
  const names = args.length === 0 ? DEFAULT_VARIANTS : args;
  return [...new Set(names)].map(parseVariant);
}

export function verifyCommands(verifyScript: string): string[][] {
  return verifyScript.split("&&").map((part) => {
    const command = part.trim();
    const words = command.split(/ +/);
    if (!PLAIN_COMMAND.test(command) || words[0].includes("=")) {
      throw new Error(
        `The verify script has a step that is not a plain command: "${command}"`,
      );
    }
    return words;
  });
}

export function projectEnvironment(
  variables: NodeJS.ProcessEnv,
  repositoryBinaries: string,
): NodeJS.ProcessEnv {
  // WHY: an inherited GIT_DIR would make the project commit into the developer's repository, and
  // this repository's binaries and npm settings would hide a dependency that the project lacks.
  const inherited = Object.entries(variables).filter(
    ([name]) => !DROPPED_VARIABLE.test(name),
  );
  const searchPath = (variables.PATH ?? "")
    .split(path.delimiter)
    .filter((entry) => entry !== repositoryBinaries);
  return {
    ...Object.fromEntries(inherited),
    PATH: searchPath.join(path.delimiter),
    CI: "true",
    TARGET_ENV: "ci",
    GATO_ALL_TESTS: "true",
    VITEST_MAX_WORKERS: "3",
    TURBO_CONCURRENCY: "1",
  } as unknown as NodeJS.ProcessEnv;
}

async function describeFailure(
  variant: Variant,
  run: VerifyOptions["run"],
): Promise<string | null> {
  try {
    const outcome = await run(variant);
    if (outcome.ok) {
      return null;
    }
    return [
      `${variant.name}: failed at "${outcome.step}"`,
      `  log: ${outcome.log}`,
      `  project: ${outcome.directory}`,
    ].join("\n");
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return `${variant.name}: could not be checked: ${reason}`;
  }
}

export async function verifyVariants(
  variants: readonly Variant[],
  { run, log }: VerifyOptions,
): Promise<0 | 1> {
  const queue = [...variants];
  const failures: string[] = [];
  const takeFromQueue = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const failure = await describeFailure(next, run);
      if (failure !== null) {
        failures.push(failure);
      }
    }
  };
  await Promise.all(Array.from({ length: VARIANTS_AT_ONCE }, takeFromQueue));
  for (const failure of failures) {
    log(failure);
  }
  if (failures.length > 0) {
    return 1;
  }
  log(`Passed: ${variants.map(({ name }) => name).join(", ")}`);
  return 0;
}
