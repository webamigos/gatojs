import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import process from "node:process";
import { URL, fileURLToPath } from "node:url";
import { check, commentLines } from "./block-comments.mjs";

const edit = (old_string, new_string, file_path = "apps/mcp/src/x.ts") => ({
  tool_name: "Edit",
  tool_input: { file_path, old_string, new_string },
});

test("blocks a new line comment", () => {
  assert.equal(check(edit("a();", "// call a\na();")).length, 1);
});

test("blocks a trailing and a block comment", () => {
  assert.equal(check(edit("", "a(); // go\n/** Docs. */\nb();")).length, 2);
});

test("keeps comments the edit only moves", () => {
  assert.deepEqual(check(edit("// kept\na();", "b();\n// kept\na();")), []);
});

test("ignores URLs and slashes inside strings", () => {
  assert.deepEqual(check(edit("", 'const u = "https://x.io/*a";')), []);
});

test("allows required markers and WHY", () => {
  const markers = [
    "// @vitest-environment jsdom",
    "// cache-scope: all — admin sweep",
    "// @ts-expect-error wrong on purpose",
    "// eslint-disable-next-line no-console",
    "// WHY: rejestr.io bills retries too",
  ].join("\n");
  assert.deepEqual(check(edit("", markers)), []);
});

test("allows a WHY that wraps onto up to three lines", () => {
  const why = "// WHY: rejestr.io bills retries too,\n// so a retry needs its own\n// budget check.\nretry();";
  assert.deepEqual(check(edit("", why)), []);
  const block = "/* WHY: rejestr.io bills retries too,\n   so a retry needs its own check. */\nretry();";
  assert.deepEqual(check(edit("", block)), []);
});

test("blocks a WHY past three lines and a comment after it", () => {
  const long = "// WHY: one\n// two\n// three\n// four\nx();\n// after";
  assert.deepEqual(check(edit("", long)), ["// four", "// after"]);
});

test("a new WHY right after another starts its own count", () => {
  const two = "// WHY: one\n// two\n// three\n// WHY: another\n// reason\nx();";
  assert.deepEqual(check(edit("", two)), []);
});

test("allows bundler directives", () => {
  assert.deepEqual(check(edit("", "path.join(/*turbopackIgnore: true*/ dir);")), []);
});

test("skips non-code and generated files", () => {
  assert.deepEqual(check(edit("", "// x", "README.md")), []);
  assert.deepEqual(check(edit("", "// x", "apps/admin/src/components/ui/button.tsx")), []);
});

test("checks a new file written whole", () => {
  const write = { tool_name: "Write", tool_input: { file_path: "/nonexistent/y.ts", content: "// hi\nx();" } };
  assert.equal(check(write).length, 1);
});

test("blocks a changed inner line of a block comment whose delimiters stay", () => {
  const before = "/*\n  old text\n*/\nx();";
  const after = "/*\n  new text\n*/\nx();";
  assert.deepEqual(check(edit(before, after)), ["new text"]);
});

test("the CLI exits 2 on a comment and 0 without one, from a path with a space", () => {
  const root = mkdtempSync(join(tmpdir(), "hook-"));
  const dir = join(root, "dir with space");
  mkdirSync(dir);
  const hook = join(dir, "block-comments.mjs");
  copyFileSync(fileURLToPath(new URL("./block-comments.mjs", import.meta.url)), hook);
  const run = (new_string) =>
    spawnSync(process.execPath, [hook], { input: JSON.stringify(edit("x();", new_string)), encoding: "utf8" });
  try {
    const blocked = run("// run x\nx();");
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /run x/);
    assert.equal(run("y();").status, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const GLOB_LINE = String.raw`const GLOB = /^src\/features\/([^/*]+)\/\*\*$/;`;
const URL_PATTERN_LINE = String.raw`const URL_PATTERN = /https?:\/\/[^/*]+/;`;
const ADDED_LINE = "export const added = 1;";
const FEATURE_GLOB_SOURCE = String.raw`const FEATURE_GLOB = /^src\/features\/([^/*]+)\//;

export function featureNameFromGlob(glob: string): string | undefined {
  const name = FEATURE_GLOB.exec(glob)?.[1];
  if (name === undefined || name === "." || name === "..") {
    return undefined;
  }
  return name;
}
`;

function runHookOnWrite({ existing, content }) {
  const root = mkdtempSync(join(tmpdir(), "hook-write-"));
  const file_path = join(root, "feature-glob.ts");
  if (existing !== undefined) {
    writeFileSync(file_path, existing);
  }
  try {
    return spawnSync(process.execPath, [fileURLToPath(new URL("./block-comments.mjs", import.meta.url))], {
      input: JSON.stringify({ tool_name: "Write", tool_input: { file_path, content } }),
      encoding: "utf8",
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("a comment opener inside a regular expression is not a comment", () => {
  assert.deepEqual(commentLines(GLOB_LINE), []);
});

test("code after a regular expression with a comment opener is not a comment", () => {
  assert.deepEqual(commentLines(`${GLOB_LINE}\n${ADDED_LINE}`), []);
});

test("the CLI allows a new file with a comment opener inside a regular expression", () => {
  assert.equal(runHookOnWrite({ content: `${GLOB_LINE}\n${ADDED_LINE}` }).status, 0);
});

test("the CLI allows a code line added to a file with a comment opener inside a regular expression", () => {
  const result = runHookOnWrite({ existing: FEATURE_GLOB_SOURCE, content: `${FEATURE_GLOB_SOURCE}${ADDED_LINE}\n` });
  assert.equal(result.status, 0);
});

test("the CLI blocks a comment added below a regular expression with a comment opener", () => {
  const result = runHookOnWrite({ existing: `${GLOB_LINE}\n`, content: `${GLOB_LINE}\n/* note */\n` });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /\/\* note \*\//);
});

for (const line of [
  "/* note */",
  "const a = 1; /* note */",
  "call(/* note */ 1)",
  "const a = {/* note */}",
  "const a = [/* note */ 1]",
  "call(1,/* note */ 2)",
  "const a =/* note */ 1",
  "const a = 1;/* note */",
  "const a = 1/* note */;",
  `${URL_PATTERN_LINE} /* note */`,
  "const ratio = a / b; /* note */",
  "const ratio = a / 2 /* note */ / b;",
  "<p>text</p> {/* note */}",
]) {
  test(`reports the block comment in: ${line}`, () => {
    assert.deepEqual(commentLines(line), [line]);
  });
}

test("reports every line of a block comment and not the code after it", () => {
  assert.deepEqual(commentLines(`/* first\nsecond\nthird */\n${ADDED_LINE}`), ["/* first", "second", "third */"]);
});

test("reports every line of a block comment opened after a regular expression with a comment opener", () => {
  assert.deepEqual(commentLines(`${URL_PATTERN_LINE} /* first\nsecond\nthird */\n${ADDED_LINE}`), [
    `${URL_PATTERN_LINE} /* first`,
    "second",
    "third */",
  ]);
});

for (const line of [
  "Path: /api {/* note */}",
  "/count /* note */;",
  "<li>{a}: /{b} {/* note */}</li>",
]) {
  test(`reports the comment after text that looks like a regular expression in: ${line}`, () => {
    assert.deepEqual(commentLines(line), [line]);
  });
}

test("reports every line of a block comment opened after text that looks like a regular expression", () => {
  assert.deepEqual(commentLines(`<p>Path: /api {/* first\nsecond */}</p>\n${ADDED_LINE}`), [
    "<p>Path: /api {/* first",
    "second */}</p>",
  ]);
});

test("an escaped slash before a star inside a regular expression is not a comment", () => {
  const line = String.raw`const SLASHES = /^a\/*b$/;`;
  assert.deepEqual(commentLines(line), []);
});

test("the CLI judges an unclosed string with many backslashes without hanging", () => {
  const content = `const a = "${"\\".repeat(80)}`;
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("./block-comments.mjs", import.meta.url))], {
    input: JSON.stringify({ tool_name: "Write", tool_input: { file_path: "/nonexistent/y.ts", content } }),
    encoding: "utf8",
    timeout: 5_000,
  });
  assert.equal(result.signal, null);
  assert.equal(result.status, 0);
});
