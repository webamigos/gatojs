import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?(\+[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/;

const GATO_CONFIG_PATH = "gato/gato.json";
const BREAKING_CHANGES_PATH = "gato/breaking-changes.json";

function assertValidVersion(version) {
  if (typeof version !== "string" || !SEMVER.test(version)) {
    throw new Error(`Invalid version: ${JSON.stringify(version)}`);
  }
}

function assertTopLevelVersion(jsonText, label = "kit.json") {
  const parsed = JSON.parse(jsonText);
  const isObject =
    parsed !== null && typeof parsed === "object" && !Array.isArray(parsed);
  if (!isObject || typeof parsed.version !== "string") {
    throw new Error(`${label} has no top-level version string`);
  }
}

function stringEnd(text, start) {
  let index = start + 1;
  while (text[index] !== '"') {
    index += text[index] === "\\" ? 2 : 1;
  }
  return index;
}

function nextNonSpace(text, start) {
  let index = start;
  while (/\s/.test(text[index] ?? "")) {
    index += 1;
  }
  return index;
}

function stringValueRanges(jsonText, { key, keyDepth }) {
  const ranges = [];
  let depth = 0;
  let index = 0;
  while (index < jsonText.length) {
    const char = jsonText[index];
    if (char === '"') {
      const end = stringEnd(jsonText, index);
      const colon = nextNonSpace(jsonText, end + 1);
      const valueStart = nextNonSpace(jsonText, colon + 1);
      const isStringOfKey =
        depth === keyDepth &&
        jsonText[colon] === ":" &&
        jsonText.slice(index, end + 1) === `"${key}"` &&
        jsonText[valueStart] === '"';
      index = end + 1;
      if (isStringOfKey) {
        index = stringEnd(jsonText, valueStart) + 1;
        ranges.push([valueStart, index]);
      }
      continue;
    }
    if (char === "{" || char === "[") {
      depth += 1;
    } else if (char === "}" || char === "]") {
      depth -= 1;
    }
    index += 1;
  }
  return ranges;
}

function replaceRange(text, [start, end], version) {
  return `${text.slice(0, start)}"${version}"${text.slice(end)}`;
}

function replaceTopLevelVersion(jsonText, version) {
  const [range] = stringValueRanges(jsonText, { key: "version", keyDepth: 1 });
  return replaceRange(jsonText, range, version);
}

function numberUnreleasedEntries(jsonText, version) {
  if (!Array.isArray(JSON.parse(jsonText))) {
    throw new Error(`${BREAKING_CHANGES_PATH} must be a list`);
  }
  return stringValueRanges(jsonText, { key: "release", keyDepth: 2 })
    .filter(([start, end]) => jsonText.slice(start, end) === '"next"')
    .reduceRight((text, range) => replaceRange(text, range, version), jsonText);
}

export function setKitVersion(kitJsonText, version) {
  assertValidVersion(version);
  assertTopLevelVersion(kitJsonText);
  return replaceTopLevelVersion(kitJsonText, version);
}

export function setGatoVersion(version, rootDir = process.cwd()) {
  assertValidVersion(version);
  const configPath = join(rootDir, GATO_CONFIG_PATH);
  const config = readFileSync(configPath, "utf8");
  assertTopLevelVersion(config, GATO_CONFIG_PATH);
  const writes = [
    { path: configPath, text: replaceTopLevelVersion(config, version) },
  ];
  const changesPath = join(rootDir, BREAKING_CHANGES_PATH);
  if (existsSync(changesPath)) {
    const changes = readFileSync(changesPath, "utf8");
    writes.push({
      path: changesPath,
      text: numberUnreleasedEntries(changes, version),
    });
  }
  for (const { path, text } of writes) {
    writeFileSync(path, text);
  }
}

function main([version]) {
  setGatoVersion(version, process.cwd());
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
