/* eslint-disable no-console -- a command-line script: the console is its output */
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  excludePattern,
  isUnchangedGatoFile,
  leftOutMessage,
  runsEveryTest,
  testsOfSuite,
  unchangedGatoTests,
  type ProjectFiles,
  type TestSuite,
} from "./lib/gato-tests";
import {
  configLeftTestsOut,
  INTEGRATION_TEST_DIRECTORIES,
  LEFT_OUT_TESTS_VARIABLE,
} from "./lib/left-out-tests";
import { runChild } from "./lib/run-child";

const STATE_FILE = ".gato/state.json";
const VITEST = path.join(
  path.dirname(createRequire(import.meta.url).resolve("vitest/package.json")),
  "vitest.mjs",
);
const INTEGRATION_CONFIG = "vitest.integration.config.ts";
const SUITE_ARGS: Record<TestSuite, string[]> = {
  unit: [],
  integration: ["-c", INTEGRATION_CONFIG],
};

function isSuite(name: string | undefined): name is TestSuite {
  return name !== undefined && Object.hasOwn(SUITE_ARGS, name);
}

function readIfExists(file: string): Buffer | null {
  try {
    return readFileSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

function readState(root: string): unknown {
  try {
    return JSON.parse(readFileSync(path.join(root, STATE_FILE), "utf8"));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`Every test runs: cannot read ${STATE_FILE} (${reason})`);
    return null;
  }
}

function hasIntegrationTestsBesides(
  leftOut: readonly string[],
  root: string,
): boolean {
  const files = INTEGRATION_TEST_DIRECTORIES.flatMap((directory) =>
    readdirSync(path.join(root, directory), {
      recursive: true,
      encoding: "utf8",
    }).map((file) => path.join(directory, file).split(path.sep).join("/")),
  );
  const skipped = new Set(leftOut);
  return testsOfSuite(files, "integration").some((file) => !skipped.has(file));
}

function runVitest(
  suite: TestSuite,
  args: readonly string[],
  env?: NodeJS.ProcessEnv,
): Promise<number> {
  return runChild(
    process.execPath,
    [VITEST, "run", ...SUITE_ARGS[suite], ...args],
    { env },
  );
}

async function runWithout(
  leftOut: readonly string[],
  suite: TestSuite,
  args: readonly string[],
): Promise<number> {
  const directory = mkdtempSync(path.join(tmpdir(), "gato-tests-"));
  const file = path.join(directory, "left-out.json");
  try {
    writeFileSync(file, JSON.stringify(leftOut.map(excludePattern)));
    return await runVitest(suite, ["--passWithNoTests", ...args], {
      ...process.env,
      [LEFT_OUT_TESTS_VARIABLE]: file,
    });
  } finally {
    if (configLeftTestsOut(file)) {
      console.error(leftOutMessage(leftOut.length, suite));
    }
    rmSync(directory, { recursive: true, force: true });
  }
}

async function main([suite, ...args]: string[]): Promise<number> {
  if (!isSuite(suite)) {
    console.error(`Unknown test suite "${suite}": use unit or integration`);
    return 1;
  }
  const root = process.cwd();
  const everything = runsEveryTest({
    isGatoRepository: existsSync(path.join(root, "gato/gato.json")),
    allTests: process.env.GATO_ALL_TESTS,
    args,
  });
  if (everything) {
    return runVitest(suite, args);
  }
  const project: ProjectFiles = {
    state: readState(root),
    readProject: (file) => readIfExists(path.join(root, file)),
  };
  const leftOut = testsOfSuite(unchangedGatoTests(project), suite);
  if (leftOut.length === 0) {
    return runVitest(suite, args);
  }
  if (
    suite === "integration" &&
    isUnchangedGatoFile(INTEGRATION_CONFIG, project) &&
    !hasIntegrationTestsBesides(leftOut, root)
  ) {
    console.error(leftOutMessage(leftOut.length, suite));
    console.error("This project has no integration tests of its own yet.");
    return 0;
  }
  return runWithout(leftOut, suite, args);
}

// WHY: Vite prints its configLoader warning once per Vitest project; an empty value in the shell brings it back.
process.env.VITE_CONFIG_NATIVE_IGNORE_WARNING ??= "true";

main(process.argv.slice(2)).then((code) => process.exit(code));
