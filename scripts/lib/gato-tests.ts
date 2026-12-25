import { createHash } from "node:crypto";
import path from "node:path";
import { z } from "zod";

export type TestSuite = "unit" | "integration";
export type ReadProjectFile = (path: string) => Buffer | null;
export type ProjectFiles = { state: unknown; readProject: ReadProjectFile };

const stateSchema = z.object({
  modules: z.record(
    z.string(),
    z.object({ files: z.record(z.string(), z.string()) }),
  ),
  ejected: z.record(z.string(), z.unknown()).default({}),
});

const PROJECT_OWNED = new Set(["managed", "seed"]);
const CODE_FILE = /^(?:src|scripts|packages|e2e)\//;
const TEST_FILE = /\.test\.tsx?$/;
const INTEGRATION_TEST_FILE = /\.integration\.test\.ts$/;
const ARCHITECTURE_TESTS = "src/__tests__/";
const PROJECT_CHECK = /\.project\.(?:test\.tsx?|integration\.test\.ts)$/;
const WHOLE_AREA =
  /^(?:src\/features|src\/shared\/lib|src\/shared\/components|packages)\/[^/]+\//;
const GLOB_CHARACTERS = /[\\!"$'()*+,?@[\]^{|}]/g;

const ALL_TESTS_SCRIPT: Record<TestSuite, string> = {
  unit: "test:all",
  integration: "test:integration:all",
};

function isInAreaOf(changed: string): (test: string) => boolean {
  const area = WHOLE_AREA.exec(changed)?.[0];
  if (area !== undefined) {
    return (test) => test.startsWith(area);
  }
  const directory = path.posix.dirname(changed);
  const directories = [directory, `${directory}/__tests__`];
  return (test) => directories.includes(path.posix.dirname(test));
}

function hasHash(content: Buffer | null, hash: string): boolean {
  return (
    content !== null &&
    createHash("sha256").update(content).digest("hex") === hash
  );
}

export function isUnchangedGatoFile(
  file: string,
  { state, readProject }: ProjectFiles,
): boolean {
  const parsed = stateSchema.safeParse(state);
  return (
    parsed.success &&
    !Object.hasOwn(parsed.data.ejected, file) &&
    Object.values(parsed.data.modules).some(
      ({ files }) =>
        Object.hasOwn(files, file) && hasHash(readProject(file), files[file]),
    )
  );
}

export function unchangedGatoTests(input: ProjectFiles): string[] {
  const state = stateSchema.safeParse(input.state);
  if (!state.success) {
    return [];
  }
  const { modules, ejected } = state.data;
  const files = Object.values(modules)
    .flatMap((module) => Object.entries(module.files))
    .filter(([file, hash]) => CODE_FILE.test(file) && !PROJECT_OWNED.has(hash));

  const changedAreas = files
    .filter(
      ([file, hash]) =>
        Object.hasOwn(ejected, file) || !hasHash(input.readProject(file), hash),
    )
    .map(([file]) => isInAreaOf(file));

  return files
    .map(([file]) => file)
    .filter(
      (file) =>
        TEST_FILE.test(file) &&
        !file.startsWith(ARCHITECTURE_TESTS) &&
        !PROJECT_CHECK.test(file) &&
        !changedAreas.some((isInArea) => isInArea(file)),
    )
    .sort();
}

export function testsOfSuite(
  paths: readonly string[],
  suite: TestSuite,
): string[] {
  return paths.filter(
    (file) => INTEGRATION_TEST_FILE.test(file) === (suite === "integration"),
  );
}

export function runsEveryTest(input: {
  isGatoRepository: boolean;
  allTests: string | undefined;
  args: readonly string[];
}): boolean {
  return (
    input.isGatoRepository ||
    input.allTests === "true" ||
    input.args.some((argument) => !argument.startsWith("-"))
  );
}

export function leftOutMessage(count: number, suite: TestSuite): string {
  const [files, them] = count === 1 ? ["file", "it"] : ["files", "them"];
  return `Left out ${count} GatoJS test ${files} that this project did not change. Run ${them} with: npm run ${ALL_TESTS_SCRIPT[suite]}`;
}

export function excludePattern(path: string): string {
  return path.replace(GLOB_CHARACTERS, "\\$&");
}
