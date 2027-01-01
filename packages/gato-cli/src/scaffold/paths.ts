import { lstat, readdir, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { REGION_FILES } from "../generate/targets.js";
import type { ProjectFacts } from "./types.js";

const WIRING_TEST_PATH =
  /^src\/features\/[a-z][a-z0-9-]*\/__tests__\/[a-z][a-z0-9-]*-workflow\.test\.ts$/;
const TEST_PATH = /(^|\/)(__tests__|e2e)\/|\.(test|spec)\.[cm]?[jt]sx?$/;

export function isTestPath(path: string): boolean {
  return TEST_PATH.test(path.replaceAll("\\", "/"));
}

export async function holdsOnlyTests(
  projectDir: string,
  folder: string,
): Promise<boolean> {
  const root = join(projectDir, folder);
  if (!(await lstat(root)).isDirectory()) {
    return false;
  }
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const contents = entries.filter((entry) => !entry.isDirectory());
  return (
    contents.length > 0 &&
    contents.every(
      (entry) =>
        entry.isFile() &&
        isTestPath(relative(projectDir, join(entry.parentPath, entry.name))),
    )
  );
}

function leavesDirectory(relativePath: string): boolean {
  return relativePath.split(sep)[0] === ".." || isAbsolute(relativePath);
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

async function nearestExisting(path: string): Promise<string> {
  let current = path;
  while (!(await exists(current))) {
    current = dirname(current);
  }
  return current;
}

async function resolvedTarget(absolute: string): Promise<string | null> {
  const existing = await nearestExisting(absolute);
  try {
    return join(await realpath(existing), relative(existing, absolute));
  } catch {
    return null;
  }
}

function toPosix(path: string): string {
  return path.split(sep).join("/");
}

function isWiringTest(path: string, wiringTest: string | undefined): boolean {
  return path === wiringTest && WIRING_TEST_PATH.test(path);
}

function ownershipProblem(
  facts: ProjectFacts,
  candidates: readonly string[],
  path: string,
  wiringTest: string | undefined,
): string | null {
  for (const candidate of candidates) {
    const owner = facts.gatoFiles.get(candidate);
    if (owner !== undefined) {
      return `Refusing to write a GatoJS file: ${path} (owned by ${owner})`;
    }
    if (facts.generatedFiles.includes(candidate)) {
      return `Refusing to write a generated file: ${path} (run npx gato generate instead)`;
    }
    if (REGION_FILES.includes(candidate)) {
      return `Refusing to write a file with GatoJS regions: ${path} (run npx gato generate instead)`;
    }
    if (isTestPath(candidate) && !isWiringTest(candidate, wiringTest)) {
      return `Refusing to write a test file: ${path} (tests are written by the test-writer)`;
    }
  }
  return null;
}

export async function targetProblems(
  facts: ProjectFacts,
  path: string,
  options: { wiringTest?: string } = {},
): Promise<string[]> {
  const projectDir = resolve(facts.projectDir);
  const absolute = resolve(projectDir, path);
  if (leavesDirectory(relative(projectDir, absolute))) {
    return [`Refusing to write outside the project: ${path}`];
  }
  const realProject = await realpath(projectDir);
  const real = await resolvedTarget(absolute);
  if (real === null) {
    return [`Refusing to write through a broken symbolic link: ${path}`];
  }
  const realRelative = relative(realProject, real);
  if (leavesDirectory(realRelative)) {
    return [
      `Refusing to write outside the project: ${path} resolves to ${real}`,
    ];
  }
  const candidates = [
    toPosix(relative(projectDir, absolute)),
    toPosix(realRelative),
  ];
  const problem = ownershipProblem(facts, candidates, path, options.wiringTest);
  return problem === null ? [] : [problem];
}
