#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { inputBaseDir, runHook, sessionDirOf } from "./hook-failure.mjs";
import { projectRelativePaths, realPathOf } from "./project-dir.mjs";

const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/i;
const EXEMPT_PATH = /(^|\/)(node_modules|generated|components\/ui)\//;
const ALLOWED =
  /^(#!|\/\/\/ <reference|\/\/ @vitest-environment|\/\/ cache-scope:|\/\/ WHY:|\/\* WHY:|\/\/ @ts-expect-error|\/\/ prettier-ignore|\/\/ eslint-(disable|enable)|\/\* eslint-(disable|enable)|\{?\/\* eslint-disable)/;

const STRING = /(["'`])(?:\\.|(?!\1)[^\\])*\1/y;
const REGEX = /\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[])+\/(?!\*)[a-z]*/y;
const BLOCK_COMMENT = /\/\*.*?(?:\*\/|$)/y;
const BEFORE_REGEX =
  /(?:[(,=:[!&|?{;]|=>|(?<![\w$.])(?:return|typeof|case|of|in|throw|await|yield|else|do|void))$/;
const NON_NULL_ASSERTION = /[\w$)\]]!$/;

function matchAt(pattern, line, index) {
  pattern.lastIndex = index;
  return pattern.exec(line)?.[0];
}

function regexAt(line, index, codeBefore) {
  const before = codeBefore.trimEnd();
  const startsRegex =
    before === ""
      ? !/[\s>]/.test(line[index + 1] ?? "")
      : BEFORE_REGEX.test(before) && !NON_NULL_ASSERTION.test(before);
  return startsRegex ? matchAt(REGEX, line, index) : undefined;
}

function stripLiterals(line) {
  let code = "";
  let index = 0;
  while (index < line.length) {
    if (line.startsWith("//", index) && /(^|\s)$/.test(code)) {
      return `${code}//`;
    }
    const comment = matchAt(BLOCK_COMMENT, line, index);
    const literal = comment
      ? undefined
      : (matchAt(STRING, line, index) ?? regexAt(line, index, code));
    code += comment ?? (literal ? '""' : line[index]);
    index += (comment ?? literal ?? line[index]).length;
  }
  return code;
}

const WHY_MAX_LINES = 3;

function isComment(line) {
  const code = stripLiterals(line).replace(
    /\/\*\s*(turbopack|webpack)\w*:[^*]*\*\//g,
    "",
  );
  return /^(\/\/|\/\*|\*|\{\/\*)/.test(code) || /\s\/\/|\/\*/.test(code);
}

function opensBlock(line) {
  const code = stripLiterals(line);
  const start = code.lastIndexOf("/*");
  return start !== -1 && !code.includes("*/", start + 2);
}

export function commentLines(source) {
  const found = [];
  let why = null;
  let inBlock = false;
  for (const line of source.split("\n").map((l) => l.trim())) {
    if (inBlock) {
      found.push(line);
      inBlock = !line.includes("*/");
      continue;
    }
    if (
      why &&
      (why.block || (/^\/\/(?!\/)/.test(line) && !/^\/\/ WHY:/.test(line)))
    ) {
      why.lines += 1;
      if (why.lines > WHY_MAX_LINES) {
        found.push(line);
      }
      if (why.block && line.includes("*/")) {
        why = null;
      }
      continue;
    }
    why = null;
    if (/^\/\/ WHY:/.test(line)) {
      why = { block: false, lines: 1 };
      continue;
    }
    if (/^\/\* WHY:/.test(line)) {
      why = line.includes("*/") ? null : { block: true, lines: 1 };
      continue;
    }
    if (!ALLOWED.test(line) && isComment(line)) {
      found.push(line);
      inBlock = opensBlock(line);
    }
  }
  return found;
}

export function addedComments(before, after) {
  const remaining = new Map();
  for (const line of commentLines(before)) {
    remaining.set(line, (remaining.get(line) ?? 0) + 1);
  }
  return commentLines(after).filter((line) => {
    const count = remaining.get(line) ?? 0;
    if (count > 0) {
      remaining.set(line, count - 1);
      return false;
    }
    return true;
  });
}

export function check({ tool_name, tool_input }, realPath, projectPaths) {
  const path = tool_input?.file_path ?? "";
  const paths = [path, realPath ?? path];
  if (
    !paths.some((candidate) => CODE_FILE.test(candidate)) ||
    (projectPaths ?? paths).every((candidate) => EXEMPT_PATH.test(candidate))
  ) {
    return [];
  }
  if (tool_name === "Edit") {
    return addedComments(
      tool_input.old_string ?? "",
      tool_input.new_string ?? "",
    );
  }
  if (tool_name === "Write") {
    const before = existsSync(path) ? readFileSync(path, "utf8") : "";
    return addedComments(before, tool_input.content ?? "");
  }
  return [];
}

const isEntrypoint =
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;

function decide(input, filePath) {
  const baseDir = inputBaseDir(input);
  const sessionDir = sessionDirOf(input);
  const absolute = resolve(baseDir, filePath);
  const realFile = realPathOf(filePath, baseDir);
  const added = check(
    { ...input, tool_input: { ...input.tool_input, file_path: absolute } },
    realFile,
    [
      ...projectRelativePaths(absolute, sessionDir),
      ...projectRelativePaths(realFile, sessionDir),
    ],
  );
  if (added.length === 0) {
    return { status: 0, stdout: "", stderr: "" };
  }
  return {
    status: 2,
    stdout: "",
    stderr:
      [
        "Blocked: this edit adds code comments. The code must explain itself.",
        "Rename, extract a function or a named constant instead. Lines found:",
        ...added.slice(0, 10).map((line) => `  ${line}`),
        `Only a non-obvious reason the code cannot show may stay, as \`// WHY: …\` in at most ${WHY_MAX_LINES} lines.`,
      ].join("\n") + "\n",
  };
}

if (isEntrypoint) {
  runHook("block-comments", decide);
}
