import { asRecord } from "./package-json.js";
import type { PackageJson, PackageJsonMigration } from "./package-json.js";

const LEGACY_SCRIPT_NAME = "wa";
const GATO_SCRIPT_NAME = "gato";
const LEGACY_BUNDLE = /(?<=^|[\s;&|("'=])\.wa\/bin\/wa\.mjs(?=$|[\s;&|)"'])/g;
const LEGACY_RUN = /(?<=^|[\s;&|("'])npm run (--silent )?wa(?=$|[\s;&|)"'])/g;

function migrateScriptValue(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }
  return value
    .replace(LEGACY_BUNDLE, ".gato/bin/gato.mjs")
    .replace(LEGACY_RUN, "npm run $1gato");
}

function renameLegacyScript(
  scripts: Record<string, unknown>,
): [string, unknown][] {
  const entries = Object.entries(scripts).map(
    ([name, value]): [string, unknown] => [name, migrateScriptValue(value)],
  );
  if (!(LEGACY_SCRIPT_NAME in scripts)) {
    return entries;
  }
  const migratedLegacy = migrateScriptValue(scripts[LEGACY_SCRIPT_NAME]);
  if (!(GATO_SCRIPT_NAME in scripts)) {
    return entries.map(([name, value]) => [
      name === LEGACY_SCRIPT_NAME ? GATO_SCRIPT_NAME : name,
      value,
    ]);
  }
  if (migrateScriptValue(scripts[GATO_SCRIPT_NAME]) !== migratedLegacy) {
    throw new Error(
      'package.json already has a "gato" script; rename it and run update again',
    );
  }
  return entries.filter(([name]) => name !== LEGACY_SCRIPT_NAME);
}

function sameEntries(
  before: Record<string, unknown>,
  after: [string, unknown][],
): boolean {
  const beforeEntries = Object.entries(before);
  return (
    beforeEntries.length === after.length &&
    beforeEntries.every(
      ([name, value], index) =>
        after[index]?.[0] === name && after[index]?.[1] === value,
    )
  );
}

export function migratePackageScripts(pkg: PackageJson): PackageJsonMigration {
  const scripts = asRecord(pkg.scripts);
  if (scripts === null) {
    return { pkg, changed: false };
  }
  const migrated = renameLegacyScript(scripts);
  if (sameEntries(scripts, migrated)) {
    return { pkg, changed: false };
  }
  return {
    pkg: { ...pkg, scripts: Object.fromEntries(migrated) },
    changed: true,
  };
}
