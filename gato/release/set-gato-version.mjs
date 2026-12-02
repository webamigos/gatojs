import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?(\+[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/;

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

function topLevelVersionValueRange(kitJsonText) {
  let depth = 0;
  let index = 0;
  while (index < kitJsonText.length) {
    const char = kitJsonText[index];
    if (char === '"') {
      const end = stringEnd(kitJsonText, index);
      const colon = nextNonSpace(kitJsonText, end + 1);
      const isVersionKey =
        depth === 1 &&
        kitJsonText[colon] === ":" &&
        kitJsonText.slice(index, end + 1) === '"version"';
      if (isVersionKey) {
        const valueStart = nextNonSpace(kitJsonText, colon + 1);
        return [valueStart, stringEnd(kitJsonText, valueStart) + 1];
      }
      index = end + 1;
      continue;
    }
    if (char === "{" || char === "[") {
      depth += 1;
    } else if (char === "}" || char === "]") {
      depth -= 1;
    }
    index += 1;
  }
  throw new Error("kit.json has no top-level version string");
}

function replaceTopLevelVersion(jsonText, version) {
  const [start, end] = topLevelVersionValueRange(jsonText);
  return `${jsonText.slice(0, start)}"${version}"${jsonText.slice(end)}`;
}

export function setKitVersion(kitJsonText, version) {
  assertValidVersion(version);
  assertTopLevelVersion(kitJsonText);
  return replaceTopLevelVersion(kitJsonText, version);
}

const VERSIONED_FILES = ["gato/gato.json", "kit/kit.json"];

export function setGatoVersion(version, rootDir = process.cwd()) {
  assertValidVersion(version);
  const files = VERSIONED_FILES.map((relativePath) => {
    const path = join(rootDir, relativePath);
    const text = readFileSync(path, "utf8");
    assertTopLevelVersion(text, relativePath);
    return { path, text };
  });
  for (const { path, text } of files) {
    writeFileSync(path, replaceTopLevelVersion(text, version));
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
