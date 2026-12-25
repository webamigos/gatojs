/* eslint-disable no-console -- a command-line script: the console is its output */
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  excludePattern,
  leftOutMessage,
  runsEveryTest,
  testsOfSuite,
  unchangedGatoTests,
  type TestSuite,
} from "./lib/gato-tests";
import { LEFT_OUT_TESTS_VARIABLE } from "./lib/left-out-tests";
import { runChild } from "./lib/run-child";

const STATE_FILE = ".gato/state.json";
const VITEST = path.join(
  path.dirname(createRequire(import.meta.url).resolve("vitest/package.json")),
  "vitest.mjs",
);
const SUITE_ARGS: Record<TestSuite, string[]> = {
  unit: [],
  integration: ["-c", "vitest.integration.config.ts"],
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

function testsToLeaveOut(
  root: string,
  suite: TestSuite,
  args: readonly string[],
): string[] {
  const everything = runsEveryTest({
    isGatoRepository: existsSync(path.join(root, "gato/gato.json")),
    allTests: process.env.GATO_ALL_TESTS,
    args,
  });
  if (everything) {
    return [];
  }
  const unchanged = unchangedGatoTests({
    state: readState(root),
    readProject: (file) => readIfExists(path.join(root, file)),
  });
  return testsOfSuite(unchanged, suite);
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
  try {
    const file = path.join(directory, "left-out.json");
    writeFileSync(file, JSON.stringify(leftOut.map(excludePattern)));
    return await runVitest(suite, ["--passWithNoTests", ...args], {
      ...process.env,
      [LEFT_OUT_TESTS_VARIABLE]: file,
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
    console.error(leftOutMessage(leftOut.length, suite));
  }
}

async function main([suite, ...args]: string[]): Promise<number> {
  if (!isSuite(suite)) {
    console.error(`Unknown test suite "${suite}": use unit or integration`);
    return 1;
  }
  const leftOut = testsToLeaveOut(process.cwd(), suite, args);
  return leftOut.length === 0
    ? runVitest(suite, args)
    : runWithout(leftOut, suite, args);
}

main(process.argv.slice(2)).then((code) => process.exit(code));
