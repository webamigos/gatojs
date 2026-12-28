import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BREAKING_CHANGES_PATH = "gato/breaking-changes.json";
const PROBLEM = `This pull request is a breaking change: add an entry with "release": "next" to ${BREAKING_CHANGES_PATH}`;

// WHY: the same rules as the conventionalcommits preset, which decides what semantic-release calls breaking.
const BREAKING_TITLE = /^\w*(\(.*\))?!: /;
const BREAKING_LINE = /^[\s|*]*(BREAKING CHANGE|BREAKING-CHANGE)[:\s]+/i;

const SQUASH_LINE_LENGTH = 72;

function wrapLine(line) {
  const [first, ...words] = line.split(" ");
  const wrapped = [first];
  for (const word of words) {
    const longer = `${wrapped.at(-1)} ${word}`;
    if (longer.length > SQUASH_LINE_LENGTH) {
      wrapped.push(word);
    } else {
      wrapped[wrapped.length - 1] = longer;
    }
  }
  return wrapped;
}

// WHY: GitHub wraps the text in the squash commit, so words from the middle of a line can start a line there.
export function isBreaking({ title, body }) {
  const lines = body.split(/\r?\n/);
  return (
    BREAKING_TITLE.test(title) ||
    [...lines, ...lines.flatMap(wrapLine)].some((line) =>
      BREAKING_LINE.test(line),
    )
  );
}

function unreleasedEntries(entries) {
  return entries
    .filter(({ release }) => release === "next")
    .map(({ module, change, action }) =>
      JSON.stringify([module, change, action]),
    );
}

export function noteProblem({ title, body, base, head }) {
  if (!isBreaking({ title, body })) {
    return null;
  }
  const known = new Set(unreleasedEntries(base));
  const isAdded = unreleasedEntries(head).some((entry) => !known.has(entry));
  return isAdded ? null : PROBLEM;
}

function parseEntries(text, label) {
  let entries;
  try {
    entries = JSON.parse(text);
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${error.message}`, {
      cause: error,
    });
  }
  if (!Array.isArray(entries)) {
    throw new Error(`${label} must be a list`);
  }
  return entries;
}

function git(rootDir, args) {
  return execFileSync("git", args, {
    cwd: rootDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function baseEntries(rootDir, baseSha) {
  if (!baseSha) {
    throw new Error("Usage: node gato/release/breaking-note.mjs <base sha>");
  }
  const commit = git(rootDir, [
    "rev-parse",
    "--verify",
    "--end-of-options",
    `${baseSha}^{commit}`,
  ]).trim();
  const listed = git(rootDir, [
    "ls-tree",
    "--name-only",
    commit,
    "--",
    BREAKING_CHANGES_PATH,
  ]);
  if (listed === "") {
    return [];
  }
  return parseEntries(
    git(rootDir, ["show", `${commit}:${BREAKING_CHANGES_PATH}`]),
    `${BREAKING_CHANGES_PATH} of ${baseSha}`,
  );
}

function headEntries(rootDir) {
  const path = join(rootDir, BREAKING_CHANGES_PATH);
  return existsSync(path)
    ? parseEntries(readFileSync(path, "utf8"), BREAKING_CHANGES_PATH)
    : [];
}

function main([baseSha], rootDir, env) {
  const problem = noteProblem({
    title: env.PR_TITLE ?? "",
    body: env.PR_BODY ?? "",
    base: baseEntries(rootDir, baseSha),
    head: headEntries(rootDir),
  });
  if (problem !== null) {
    throw new Error(problem);
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    main(process.argv.slice(2), process.cwd(), process.env);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
