import { asRecord } from "./package-json.js";
import type { PackageJson, PackageJsonMigration } from "./package-json.js";

const CLI_PACKAGE = "gato-cli";
const VERSION =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const RANGE = /^(\^|~|=)?\s*(.+)$/;

interface Version {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

function parseVersion(value: string): Version | null {
  const match = VERSION.exec(value.trim());
  if (match === null) {
    return null;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  };
}

function compareCore(a: Version, b: Version): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

function sameCore(a: Version, b: Version): boolean {
  return compareCore(a, b) === 0;
}

function caretUpperBound(lower: Version): Version {
  if (lower.major > 0) {
    return { major: lower.major + 1, minor: 0, patch: 0, prerelease: null };
  }
  if (lower.minor > 0) {
    return { major: 0, minor: lower.minor + 1, patch: 0, prerelease: null };
  }
  return { major: 0, minor: 0, patch: lower.patch + 1, prerelease: null };
}

function tildeUpperBound(lower: Version): Version {
  return {
    major: lower.major,
    minor: lower.minor + 1,
    patch: 0,
    prerelease: null,
  };
}

function rangeIncludes(range: string, version: Version): boolean | null {
  const match = RANGE.exec(range.trim());
  const lower = match === null ? null : parseVersion(match[2] ?? "");
  if (match === null || lower === null) {
    return null;
  }
  const operator = match[1] ?? "=";
  if (operator === "=") {
    return sameCore(lower, version) && lower.prerelease === version.prerelease;
  }
  if (version.prerelease !== null) {
    return sameCore(lower, version) && lower.prerelease !== null;
  }
  const upper =
    operator === "^" ? caretUpperBound(lower) : tildeUpperBound(lower);
  return compareCore(version, lower) >= 0 && compareCore(version, upper) < 0;
}

export function migrateCliDependency(
  pkg: PackageJson,
  runningVersion: string,
): PackageJsonMigration {
  const devDependencies = asRecord(pkg.devDependencies);
  const range = devDependencies?.[CLI_PACKAGE];
  const running = parseVersion(runningVersion);
  if (
    devDependencies === null ||
    typeof range !== "string" ||
    running === null
  ) {
    return { pkg, changed: false };
  }
  if (rangeIncludes(range, running) !== false) {
    return { pkg, changed: false };
  }
  return {
    pkg: {
      ...pkg,
      devDependencies: {
        ...devDependencies,
        [CLI_PACKAGE]: `^${runningVersion}`,
      },
    },
    changed: true,
  };
}
