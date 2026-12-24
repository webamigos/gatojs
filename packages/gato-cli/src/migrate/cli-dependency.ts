import { compareCodePoint } from "../compare.js";
import {
  asRecord,
  formatPackageJson,
  parsePackageJson,
} from "./package-json.js";
import type { PackageJson, PackageJsonMigration } from "./package-json.js";

const CLI_PACKAGE = "gato-cli";
const ANY_VERSION = "*";
const SECTIONS = ["dependencies", "devDependencies"] as const;
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;
const OPERATOR = /^[\^~=]/;

type Version = [major: number, minor: number, patch: number];

function parseVersion(value: string): Version | null {
  const match = VERSION.exec(value);
  return match === null
    ? null
    : [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersions(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function upperBound(operator: string, [major, minor, patch]: Version): Version {
  if (operator === "~") {
    return [major, minor + 1, 0];
  }
  if (operator !== "^") {
    return [major, minor, patch + 1];
  }
  if (major > 0) {
    return [major + 1, 0, 0];
  }
  if (minor > 0) {
    return [0, minor + 1, 0];
  }
  return [0, 0, patch + 1];
}

function rangeExcludes(range: string, running: Version): boolean {
  const trimmed = range.trim();
  const operator = OPERATOR.test(trimmed) ? trimmed.slice(0, 1) : "";
  const lower = parseVersion(trimmed.slice(operator.length));
  return (
    lower !== null &&
    (compareVersions(running, lower) < 0 ||
      compareVersions(running, upperBound(operator, lower)) >= 0)
  );
}

export function declaredCliRange(pkg: PackageJson): string | null {
  const range = asRecord(pkg.devDependencies)?.[CLI_PACKAGE];
  return typeof range === "string" ? range : null;
}

export function cliRangeFor(runningVersion: string): string {
  return parseVersion(runningVersion) === null
    ? ANY_VERSION
    : `^${runningVersion}`;
}

function withCli(dependencies: PackageJson, value: unknown): PackageJson {
  const entries = Object.entries(dependencies);
  const later = entries.findIndex(
    ([name]) => compareCodePoint(name, CLI_PACKAGE) === 1,
  );
  const position = later === -1 ? entries.length : later;
  entries.splice(position, 0, [CLI_PACKAGE, value]);
  return Object.fromEntries(entries);
}

export function migrateCliDependency(
  pkg: PackageJson,
  runningVersion: string,
): PackageJsonMigration {
  const devDependencies = asRecord(pkg.devDependencies) ?? {};
  const range = devDependencies[CLI_PACKAGE];
  if (range === undefined) {
    return asRecord(pkg.dependencies)?.[CLI_PACKAGE] === undefined
      ? {
          pkg: {
            ...pkg,
            devDependencies: withCli(
              devDependencies,
              cliRangeFor(runningVersion),
            ),
          },
          changed: true,
        }
      : { pkg, changed: false };
  }
  const running = parseVersion(runningVersion);
  if (
    typeof range !== "string" ||
    running === null ||
    (range !== ANY_VERSION && !rangeExcludes(range, running))
  ) {
    return { pkg, changed: false };
  }
  return {
    pkg: {
      ...pkg,
      devDependencies: {
        ...devDependencies,
        [CLI_PACKAGE]: cliRangeFor(runningVersion),
      },
    },
    changed: true,
  };
}

function sectionsWithCli(pkg: PackageJson): (typeof SECTIONS)[number][] {
  return SECTIONS.filter(
    (section) => asRecord(pkg[section])?.[CLI_PACKAGE] !== undefined,
  );
}

export function addCliDependency(
  raw: string,
  runningVersion: string,
): string | null {
  const pkg = parsePackageJson(raw);
  if (pkg === null || sectionsWithCli(pkg).length > 0) {
    return null;
  }
  return formatPackageJson(migrateCliDependency(pkg, runningVersion).pkg, raw);
}

export function removeCliDependency(raw: string): string | null {
  const pkg = parsePackageJson(raw);
  const sections = pkg === null ? [] : sectionsWithCli(pkg);
  if (pkg === null || sections.length === 0) {
    return null;
  }
  const without = { ...pkg };
  for (const section of sections) {
    without[section] = Object.fromEntries(
      Object.entries(pkg[section] as PackageJson).filter(
        ([name]) => name !== CLI_PACKAGE,
      ),
    );
  }
  return formatPackageJson(without, raw);
}

export function restoreCliDependency(raw: string, original: string): string {
  const pkg = JSON.parse(raw) as PackageJson;
  const source = JSON.parse(original) as PackageJson;
  for (const section of sectionsWithCli(source)) {
    pkg[section] = withCli(
      asRecord(pkg[section]) ?? {},
      (source[section] as PackageJson)[CLI_PACKAGE],
    );
  }
  return formatPackageJson(pkg, raw);
}
