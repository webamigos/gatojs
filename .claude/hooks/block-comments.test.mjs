import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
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
  const why =
    "// WHY: rejestr.io bills retries too,\n// so a retry needs its own\n// budget check.\nretry();";
  assert.deepEqual(check(edit("", why)), []);
  const block =
    "/* WHY: rejestr.io bills retries too,\n   so a retry needs its own check. */\nretry();";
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
  assert.deepEqual(
    check(edit("", "path.join(/*turbopackIgnore: true*/ dir);")),
    [],
  );
});

test("skips non-code and generated files", () => {
  assert.deepEqual(check(edit("", "// x", "README.md")), []);
  assert.deepEqual(
    check(edit("", "// x", "apps/admin/src/components/ui/button.tsx")),
    [],
  );
});

test("checks a new file written whole", () => {
  const write = {
    tool_name: "Write",
    tool_input: { file_path: "/nonexistent/y.ts", content: "// hi\nx();" },
  };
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
  const hooksDir = fileURLToPath(new URL(".", import.meta.url));
  for (const name of readdirSync(hooksDir).filter(
    (file) => file.endsWith(".mjs") && !file.endsWith(".test.mjs"),
  )) {
    copyFileSync(join(hooksDir, name), join(dir, name));
  }
  const hook = join(dir, "block-comments.mjs");
  const run = (new_string) =>
    spawnSync(process.execPath, [hook], {
      input: JSON.stringify(edit("x();", new_string)),
      encoding: "utf8",
    });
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
    return spawnSync(
      process.execPath,
      [fileURLToPath(new URL("./block-comments.mjs", import.meta.url))],
      {
        input: JSON.stringify({
          tool_name: "Write",
          tool_input: { file_path, content },
        }),
        encoding: "utf8",
      },
    );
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
  assert.equal(
    runHookOnWrite({ content: `${GLOB_LINE}\n${ADDED_LINE}` }).status,
    0,
  );
});

test("the CLI allows a code line added to a file with a comment opener inside a regular expression", () => {
  const result = runHookOnWrite({
    existing: FEATURE_GLOB_SOURCE,
    content: `${FEATURE_GLOB_SOURCE}${ADDED_LINE}\n`,
  });
  assert.equal(result.status, 0);
});

test("the CLI blocks a comment added below a regular expression with a comment opener", () => {
  const result = runHookOnWrite({
    existing: `${GLOB_LINE}\n`,
    content: `${GLOB_LINE}\n/* note */\n`,
  });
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
  assert.deepEqual(commentLines(`/* first\nsecond\nthird */\n${ADDED_LINE}`), [
    "/* first",
    "second",
    "third */",
  ]);
});

test("reports every line of a block comment opened after a regular expression with a comment opener", () => {
  assert.deepEqual(
    commentLines(
      `${URL_PATTERN_LINE} /* first\nsecond\nthird */\n${ADDED_LINE}`,
    ),
    [`${URL_PATTERN_LINE} /* first`, "second", "third */"],
  );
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
  assert.deepEqual(
    commentLines(`<p>Path: /api {/* first\nsecond */}</p>\n${ADDED_LINE}`),
    ["<p>Path: /api {/* first", "second */}</p>"],
  );
});

test("an escaped slash before a star inside a regular expression is not a comment", () => {
  const line = String.raw`const SLASHES = /^a\/*b$/;`;
  assert.deepEqual(commentLines(line), []);
});

test("the CLI judges an unclosed string with many backslashes without hanging", () => {
  const content = `const a = "${"\\".repeat(80)}`;
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("./block-comments.mjs", import.meta.url))],
    {
      input: JSON.stringify({
        tool_name: "Write",
        tool_input: { file_path: "/nonexistent/y.ts", content },
      }),
      encoding: "utf8",
      timeout: 5_000,
    },
  );
  assert.equal(result.signal, null);
  assert.equal(result.status, 0);
});

const blockCommentsHook = fileURLToPath(
  new URL("./block-comments.mjs", import.meta.url),
);

const BLOCKED_NOTE =
  "Blocked: this edit adds code comments. The code must explain itself.\nRename, extract a function or a named constant instead. Lines found:\n  // note\nOnly a non-obvious reason the code cannot show may stay, as `// WHY: …` in at most 3 lines.\n";

const runBlockComments = ({ stdin, cwd }) =>
  spawnSync(process.execPath, [blockCommentsHook], {
    cwd,
    input: stdin,
    encoding: "utf8",
    timeout: 10_000,
  });

const withTempDirs = (run) => {
  const root = mkdtempSync(join(tmpdir(), "block comments "));
  try {
    const inputDir = join(root, "input");
    const processDir = join(root, "process");
    mkdirSync(inputDir, { recursive: true });
    mkdirSync(processDir, { recursive: true });
    run({ root, inputDir, processDir });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const NOT_AN_OBJECT =
  "The block-comments hook could not check this edit: its input is not a JSON object. Fix the cause, then edit again.\n";

for (const stdin of ["not json", "null", "[]", '"x"']) {
  test(`the CLI blocks with the reason when its input is ${stdin}, which is not a JSON object`, () =>
    withTempDirs(({ processDir }) => {
      const result = runBlockComments({ stdin, cwd: processDir });
      assert.equal(result.status, 2);
      assert.equal(result.stdout, "");
      assert.equal(result.stderr, NOT_AN_OBJECT);
    }));
}

for (const stdin of [
  "{}",
  '{"tool_input":{}}',
  '{"tool_name":"Write","tool_input":{"file_path":42,"content":"// note\\n"}}',
]) {
  test(`the CLI allows silently a JSON object without a string file path: ${stdin}`, () =>
    withTempDirs(({ processDir }) => {
      const result = runBlockComments({ stdin, cwd: processDir });
      assert.equal(result.status, 0);
      assert.equal(result.stdout, "");
      assert.equal(result.stderr, "");
    }));
}

test("check treats an upper-case code file extension as code", () => {
  assert.deepEqual(
    check({
      tool_name: "Write",
      tool_input: {
        file_path: "src/a.TS",
        content: "// note\nexport const a = 1;\n",
      },
    }),
    ["// note"],
  );
});

test("the CLI blocks a comment written to a file with an upper-case .TS extension", () =>
  withTempDirs(({ processDir }) => {
    const result = runBlockComments({
      stdin: JSON.stringify({
        tool_name: "Write",
        tool_input: {
          file_path: "src/a.TS",
          content: "// note\nexport const a = 1;\n",
        },
        cwd: processDir,
      }),
      cwd: processDir,
    });
    assert.equal(result.status, 2);
    assert.equal(result.stderr, BLOCKED_NOTE);
  }));

test("the CLI reads the existing file of a relative path from the input cwd, not the process folder", () =>
  withTempDirs(({ inputDir, processDir }) => {
    const content = "// old note\nexport const a = 1;\n";
    mkdirSync(join(inputDir, "src"), { recursive: true });
    writeFileSync(join(inputDir, "src", "a.ts"), content);
    const result = runBlockComments({
      stdin: JSON.stringify({
        tool_name: "Write",
        tool_input: { file_path: "src/a.ts", content },
        cwd: inputDir,
      }),
      cwd: processDir,
    });
    assert.equal(result.status, 0);
    assert.equal(result.stderr, "");
  }));

test("the CLI counts a comment as added when only the process folder holds the relative path and the input cwd does not", () =>
  withTempDirs(({ inputDir, processDir }) => {
    const content = "// old note\nexport const a = 1;\n";
    mkdirSync(join(processDir, "src"), { recursive: true });
    writeFileSync(join(processDir, "src", "a.ts"), content);
    const result = runBlockComments({
      stdin: JSON.stringify({
        tool_name: "Write",
        tool_input: { file_path: "src/a.ts", content },
        cwd: inputDir,
      }),
      cwd: processDir,
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /^Blocked: this edit adds code comments\./);
    assert.match(result.stderr, /\/\/ old note/);
  }));

test("the CLI still resolves a relative path against the process folder when the input has no cwd", () =>
  withTempDirs(({ processDir }) => {
    const content = "// old note\nexport const a = 1;\n";
    mkdirSync(join(processDir, "src"), { recursive: true });
    writeFileSync(join(processDir, "src", "a.ts"), content);
    const result = runBlockComments({
      stdin: JSON.stringify({
        tool_name: "Write",
        tool_input: { file_path: "src/a.ts", content },
      }),
      cwd: processDir,
    });
    assert.equal(result.status, 0);
    assert.equal(result.stderr, "");
  }));

const skipOnWindows = {
  skip: process.platform === "win32" && "symlinks need extra rights on Windows",
};

test(
  "the CLI blocks a comment written to a .ts path that is a symlink to a text file",
  skipOnWindows,
  () =>
    withTempDirs(({ inputDir }) => {
      mkdirSync(join(inputDir, "notes"), { recursive: true });
      mkdirSync(join(inputDir, "src"), { recursive: true });
      writeFileSync(join(inputDir, "notes", "a.txt"), "plain text\n");
      symlinkSync(join("..", "notes", "a.txt"), join(inputDir, "src", "a.ts"));
      const result = runBlockComments({
        stdin: JSON.stringify({
          tool_name: "Write",
          tool_input: {
            file_path: join(inputDir, "src", "a.ts"),
            content: "// note\nexport const a = 1;\n",
          },
          cwd: inputDir,
        }),
        cwd: inputDir,
      });
      assert.equal(result.status, 2);
      assert.match(result.stderr, /^Blocked: this edit adds code comments\./);
    }),
);

for (const subfolder of ["", "e2e", "e2e/"]) {
  test(`the CLI allows silently an empty file path with the input cwd "<folder>/${subfolder}"`, () =>
    withTempDirs(({ inputDir }) => {
      const cwd = join(inputDir, subfolder);
      mkdirSync(cwd, { recursive: true });
      const result = runBlockComments({
        stdin: JSON.stringify({
          tool_name: "Write",
          tool_input: { file_path: "", content: "// note\n" },
          cwd,
        }),
        cwd,
      });
      assert.equal(result.status, 0);
      assert.equal(result.stdout, "");
      assert.equal(result.stderr, "");
    }));
}

const writeThroughSymlink = ({ dir, link, target }) => {
  mkdirSync(join(dir, dirname(target)), { recursive: true });
  mkdirSync(join(dir, dirname(link)), { recursive: true });
  writeFileSync(join(dir, target), "export const a = 1;\n");
  symlinkSync(
    relative(dirname(join(dir, link)), join(dir, target)),
    join(dir, link),
  );
  return runBlockComments({
    stdin: JSON.stringify({
      tool_name: "Write",
      tool_input: {
        file_path: join(dir, link),
        content: "// note\nexport const a = 1;\n",
      },
      cwd: dir,
    }),
    cwd: dir,
  });
};

test(
  "the CLI blocks a comment written to a text path that is a symlink to a .ts file",
  skipOnWindows,
  () =>
    withTempDirs(({ inputDir }) => {
      const result = writeThroughSymlink({
        dir: inputDir,
        link: "notes/a.txt",
        target: "src/a.ts",
      });
      assert.equal(result.status, 2);
      assert.match(result.stderr, /^Blocked: this edit adds code comments\./);
    }),
);

test(
  "the CLI blocks a comment written to an exempt path that is a symlink to a non-exempt file",
  skipOnWindows,
  () =>
    withTempDirs(({ inputDir }) => {
      const result = writeThroughSymlink({
        dir: inputDir,
        link: "src/components/ui/a.ts",
        target: "src/lib/a.ts",
      });
      assert.equal(result.status, 2);
      assert.match(result.stderr, /^Blocked: this edit adds code comments\./);
    }),
);

const NOTE_CONTENT = "// note\nexport const a = 1;\n";
const BLOCKED_PREFIX = /^Blocked: this edit adds code comments\./;

const runWriteInSession = ({ sessionDir, cwd, filePath }) =>
  spawnSync(process.execPath, [blockCommentsHook], {
    cwd,
    input: JSON.stringify({
      tool_name: "Write",
      tool_input: { file_path: filePath, content: NOTE_CONTENT },
      cwd,
    }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: sessionDir },
    encoding: "utf8",
    timeout: 10_000,
  });

const withRealRoot = (run) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "block comments ")));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const STATE_JSON = JSON.stringify({
  modules: { core: { version: "0.112.0", files: {} } },
});

const markProject = (dir) => {
  mkdirSync(join(dir, ".gato"), { recursive: true });
  writeFileSync(join(dir, ".gato", "state.json"), STATE_JSON);
};

const markGitRoot = (dir) => mkdirSync(join(dir, ".git"), { recursive: true });

const withCheckoutUnderGenerated = (marker, run) =>
  withRealRoot((root) => {
    const app = join(root, "generated", "app");
    mkdirSync(app, { recursive: true });
    if (marker === "state") {
      markProject(app);
    }
    if (marker === "git") {
      markGitRoot(app);
    }
    run({ root, app });
  });

for (const filePath of ["src/a.ts", "<checkout>/src/a.ts"]) {
  test(`the CLI blocks a comment in ${filePath} of a project checked out under a folder named generated`, () =>
    withCheckoutUnderGenerated("state", ({ app }) => {
      const result = runWriteInSession({
        sessionDir: app,
        cwd: app,
        filePath: filePath.replace("<checkout>", app),
      });
      assert.equal(result.status, 2);
      assert.match(result.stderr, BLOCKED_PREFIX);
    }));

  test(`the CLI blocks a comment in ${filePath} of a git checkout without state under a folder named generated`, () =>
    withCheckoutUnderGenerated("git", ({ app }) => {
      const result = runWriteInSession({
        sessionDir: app,
        cwd: app,
        filePath: filePath.replace("<checkout>", app),
      });
      assert.equal(result.status, 2);
      assert.match(result.stderr, BLOCKED_PREFIX);
    }));

  test(`the CLI blocks a comment in ${filePath} of a session folder under a folder named generated without project or git`, () =>
    withCheckoutUnderGenerated("none", ({ app }) => {
      const result = runWriteInSession({
        sessionDir: app,
        cwd: app,
        filePath: filePath.replace("<checkout>", app),
      });
      assert.equal(result.status, 2);
      assert.match(result.stderr, BLOCKED_PREFIX);
    }));
}

for (const exempt of [
  "src/components/ui/a.ts",
  "src/generated/a.ts",
  "node_modules/x/a.ts",
]) {
  test(`the CLI allows a comment in the exempt ${exempt} of a project under a folder named generated`, () =>
    withCheckoutUnderGenerated("state", ({ app }) => {
      const result = runWriteInSession({
        sessionDir: app,
        cwd: app,
        filePath: join(app, exempt),
      });
      assert.equal(result.status, 0);
      assert.equal(result.stderr, "");
    }));
}

const writeThroughSymlinkInSession = ({ dir, link, target }) => {
  mkdirSync(join(dir, dirname(target)), { recursive: true });
  mkdirSync(join(dir, dirname(link)), { recursive: true });
  writeFileSync(join(dir, target), "export const a = 1;\n");
  symlinkSync(
    relative(dirname(join(dir, link)), join(dir, target)),
    join(dir, link),
  );
  return runWriteInSession({
    sessionDir: dir,
    cwd: dir,
    filePath: join(dir, link),
  });
};

test(
  "the CLI blocks a comment in a non-exempt path that is a symlink to an exempt file, in a project under a folder named generated",
  skipOnWindows,
  () =>
    withCheckoutUnderGenerated("state", ({ app }) => {
      const result = writeThroughSymlinkInSession({
        dir: app,
        link: "src/a.ts",
        target: "src/components/ui/a.ts",
      });
      assert.equal(result.status, 2);
      assert.match(result.stderr, BLOCKED_PREFIX);
    }),
);

test(
  "the CLI blocks a comment in an exempt path that is a symlink to a non-exempt file, in a project under a folder named generated",
  skipOnWindows,
  () =>
    withCheckoutUnderGenerated("state", ({ app }) => {
      const result = writeThroughSymlinkInSession({
        dir: app,
        link: "src/components/ui/a.ts",
        target: "src/lib/a.ts",
      });
      assert.equal(result.status, 2);
      assert.match(result.stderr, BLOCKED_PREFIX);
    }),
);

test("the CLI judges a file outside the session folder by its name alone, so a folder named generated above it does not exempt it", () =>
  withRealRoot((root) => {
    const app = join(root, "app");
    mkdirSync(app, { recursive: true });
    mkdirSync(join(root, "generated"), { recursive: true });
    const result = runWriteInSession({
      sessionDir: app,
      cwd: app,
      filePath: join(root, "generated", "x.ts"),
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, BLOCKED_PREFIX);
  }));

test("the CLI judges a file against its project below the git root, not against the git root", () =>
  withRealRoot((root) => {
    const repo = join(root, "repo");
    const app = join(repo, "generated", "app");
    markGitRoot(repo);
    mkdirSync(app, { recursive: true });
    markProject(app);
    const result = runWriteInSession({
      sessionDir: repo,
      cwd: repo,
      filePath: join(app, "src", "a.ts"),
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, BLOCKED_PREFIX);
  }));

for (const filePath of ["src/widgets/a.ts", "<checkout>/src/widgets/a.ts"]) {
  test(
    `the CLI blocks a comment in ${filePath} of a git project where src/widgets is a folder symlink to the exempt components/ui`,
    skipOnWindows,
    () =>
      withRealRoot((root) => {
        const app = join(root, "app");
        markGitRoot(app);
        mkdirSync(join(app, "src", "components", "ui"), { recursive: true });
        symlinkSync(
          join("components", "ui"),
          join(app, "src", "widgets"),
          "junction",
        );
        const result = runWriteInSession({
          sessionDir: app,
          cwd: app,
          filePath: filePath.replace("<checkout>", app),
        });
        assert.equal(result.status, 2);
        assert.match(result.stderr, BLOCKED_PREFIX);
      }),
  );
}
