import { isTestPath } from "../../.claude/hooks/protect-tests.mjs";

export interface ChangedFileClassification {
  tests: string[];
  lockAdjacent: string[];
}

const LOCK_ADJACENT_DIRECTORIES = ["src/test/", ".claude/"];
const LOCK_ADJACENT_BASENAME =
  /^(vitest.*\.ts|playwright\.config\.ts|stryker.*\.json|mutation-gate.*\.json)$/;

function normalize(file: string): string {
  return file.replaceAll("\\", "/");
}

function isLockAdjacent(file: string): boolean {
  const normalized = normalize(file);
  const basename = normalized.slice(normalized.lastIndexOf("/") + 1);
  return (
    LOCK_ADJACENT_DIRECTORIES.some((directory) =>
      normalized.startsWith(directory),
    ) || LOCK_ADJACENT_BASENAME.test(basename)
  );
}

export function classifyChangedFiles(
  files: string[],
): ChangedFileClassification {
  const tests = files.filter((file) => isTestPath(file));
  const lockAdjacent = files.filter(
    (file) => !isTestPath(file) && isLockAdjacent(file),
  );
  return { tests, lockAdjacent };
}
