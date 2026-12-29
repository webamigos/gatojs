import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import process from "node:process";
import { fileURLToPath } from "node:url";
import * as protectTests from "./protect-tests.mjs";

const { isBlocked, isTestPath, readPhase } = protectTests;

const NEW_PHASE = join(".gato", "phase");
const LEGACY_PHASE = join(".superpowers", "phase");

const edit = (file_path) => ({ tool_name: "Edit", tool_input: { file_path } });

const hookScript = fileURLToPath(
  new URL("./protect-tests.mjs", import.meta.url),
);

const withCheckouts = (run) => {
  const root = mkdtempSync(join(tmpdir(), "protect tests "));
  const main = join(root, "main");
  const worktree = join(main, ".claude", "worktrees", "task");
  try {
    mkdirSync(join(main, ".git", "worktrees", "task"), { recursive: true });
    mkdirSync(worktree, { recursive: true });
    writeFileSync(
      join(worktree, ".git"),
      `gitdir: ${join(main, ".git", "worktrees", "task")}\n`,
    );
    run({ main, worktree });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const withProjectDir = (run) => {
  const dir = mkdtempSync(join(tmpdir(), "protect tests "));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const writePhase = (checkout, phaseFile, phase) => {
  mkdirSync(dirname(join(checkout, phaseFile)), { recursive: true });
  writeFileSync(join(checkout, phaseFile), phase);
};

const enterImplementPhase = (checkout, phaseFile) =>
  writePhase(checkout, phaseFile, "implement\n");

const runHook = ({ sessionDir, cwd, filePath }) =>
  spawnSync(process.execPath, [hookScript], {
    cwd,
    input: JSON.stringify({ ...edit(filePath), cwd }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: sessionDir },
    timeout: 10_000,
  });

const runInProject = (dir, relativePath) =>
  runHook({ sessionDir: dir, cwd: dir, filePath: join(dir, relativePath) });

const phaseFileCases = [
  { phaseFile: NEW_PHASE, named: /\.gato\/phase/, label: ".gato/phase" },
  {
    phaseFile: LEGACY_PHASE,
    named: /\.superpowers\/phase/,
    label: "legacy .superpowers/phase",
  },
];

test("recognises unit, spec and e2e test paths", () => {
  for (const path of [
    "/repo/src/shared/lib/__tests__/env.test.ts",
    "src/features/x/components/form.test.tsx",
    "packages/cli/src/a.spec.mts",
    "e2e/core-auth.spec.ts",
    "/repo/e2e/helpers.ts",
    "C:\\repo\\src\\__tests__\\a.ts",
  ]) {
    assert.equal(isTestPath(path), true, path);
  }
});

test("leaves production code and lookalike names alone", () => {
  for (const path of [
    "src/shared/lib/env.ts",
    "src/features/testimonials/service.ts",
    "src/contest.ts",
    "src/latest.tsx",
    "docs/e2e-notes.md",
  ]) {
    assert.equal(isTestPath(path), false, path);
  }
});

test("blocks a test edit only in the implement phase", () => {
  const testEdit = edit("src/__tests__/a.test.ts");
  assert.equal(isBlocked(testEdit, "implement"), true);
  assert.equal(isBlocked(testEdit, "test"), false);
  assert.equal(isBlocked(testEdit, null), false);
  assert.equal(isBlocked(edit("src/a.ts"), "implement"), false);
  assert.equal(
    isBlocked({ tool_name: "Write", tool_input: {} }, "implement"),
    false,
  );
});

test("the phase file is .gato/phase and the legacy one is .superpowers/phase", () => {
  assert.equal(protectTests.PHASE_FILE, join(".gato", "phase"));
  assert.equal(protectTests.LEGACY_PHASE_FILE, join(".superpowers", "phase"));
  assert.equal(protectTests.IMPLEMENT_PHASE, "implement");
});

test("PHASE_FILES lists the new phase file first and the legacy one second", () => {
  assert.deepEqual(protectTests.PHASE_FILES, [
    join(".gato", "phase"),
    join(".superpowers", "phase"),
  ]);
});

test(
  "on posix the phase files are .gato/phase and .superpowers/phase",
  { skip: process.platform === "win32" },
  () => {
    assert.equal(protectTests.PHASE_FILE, ".gato/phase");
    assert.equal(protectTests.LEGACY_PHASE_FILE, ".superpowers/phase");
    assert.deepEqual(protectTests.PHASE_FILES, [
      ".gato/phase",
      ".superpowers/phase",
    ]);
  },
);

test("reads a trimmed phase from .gato/phase by default", () =>
  withProjectDir((dir) => {
    assert.equal(readPhase(dir), null);
    writePhase(dir, NEW_PHASE, "implement\n");
    assert.equal(readPhase(dir), "implement");
  }));

test("readPhase without a phase file argument ignores the legacy file", () =>
  withProjectDir((dir) => {
    enterImplementPhase(dir, LEGACY_PHASE);
    assert.equal(readPhase(dir), null);
  }));

test("readPhase reads the phase file passed as the second argument", () =>
  withProjectDir((dir) => {
    enterImplementPhase(dir, LEGACY_PHASE);
    assert.equal(readPhase(dir, LEGACY_PHASE), "implement");
    assert.equal(readPhase(dir, NEW_PHASE), null);
  }));

test("readPhase with the legacy file argument ignores .gato/phase", () =>
  withProjectDir((dir) => {
    writePhase(dir, NEW_PHASE, "  implement \n");
    assert.equal(readPhase(dir, LEGACY_PHASE), null);
    assert.equal(readPhase(dir, NEW_PHASE), "implement");
  }));

test("the CLI exits 0 on a test edit when neither phase file exists", () =>
  withProjectDir((dir) => {
    const result = runInProject(dir, "src/__tests__/a.test.ts");
    assert.equal(result.status, 0);
    assert.equal(result.stderr.toString(), "");
  }));

test("the CLI exits 2 on a test edit when .gato/phase is implement and names that file", () =>
  withProjectDir((dir) => {
    enterImplementPhase(dir, NEW_PHASE);
    const blocked = runInProject(dir, "src/__tests__/a.test.ts");
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr.toString(), /tests are read-only/);
    assert.match(blocked.stderr.toString(), /\.gato\/phase/);
    assert.doesNotMatch(blocked.stderr.toString(), /\.superpowers/);
  }));

test("the CLI exits 0 on a production edit when .gato/phase is implement", () =>
  withProjectDir((dir) => {
    enterImplementPhase(dir, NEW_PHASE);
    assert.equal(runInProject(dir, "src/a.ts").status, 0);
  }));

test("the CLI exits 2 on a test edit when only the legacy .superpowers/phase is implement and names that file", () =>
  withProjectDir((dir) => {
    enterImplementPhase(dir, LEGACY_PHASE);
    const blocked = runInProject(dir, "src/__tests__/a.test.ts");
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr.toString(), /tests are read-only/);
    assert.match(blocked.stderr.toString(), /\.superpowers\/phase/);
    assert.doesNotMatch(blocked.stderr.toString(), /\.gato/);
  }));

test("the CLI exits 0 on a production edit when only the legacy .superpowers/phase is implement", () =>
  withProjectDir((dir) => {
    enterImplementPhase(dir, LEGACY_PHASE);
    assert.equal(runInProject(dir, "src/a.ts").status, 0);
  }));

test("the CLI exits 0 on a test edit when .gato/phase holds a phase other than implement", () =>
  withProjectDir((dir) => {
    writePhase(dir, NEW_PHASE, "test\n");
    assert.equal(runInProject(dir, "src/__tests__/a.test.ts").status, 0);
  }));

test("the CLI exits 0 on a test edit when the legacy .superpowers/phase holds a phase other than implement", () =>
  withProjectDir((dir) => {
    writePhase(dir, LEGACY_PHASE, "test\n");
    assert.equal(runInProject(dir, "src/__tests__/a.test.ts").status, 0);
  }));

test("the CLI blocks a test edit when .gato/phase is test but the legacy .superpowers/phase is implement", () =>
  withProjectDir((dir) => {
    writePhase(dir, NEW_PHASE, "test\n");
    enterImplementPhase(dir, LEGACY_PHASE);
    const blocked = runInProject(dir, "src/__tests__/a.test.ts");
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr.toString(), /\.superpowers\/phase/);
  }));

test("the CLI blocks a test edit when the legacy .superpowers/phase is test but .gato/phase is implement", () =>
  withProjectDir((dir) => {
    writePhase(dir, LEGACY_PHASE, "test\n");
    enterImplementPhase(dir, NEW_PHASE);
    const blocked = runInProject(dir, "src/__tests__/a.test.ts");
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr.toString(), /\.gato\/phase/);
  }));

test("the CLI names only .gato/phase when both phase files are implement", () =>
  withProjectDir((dir) => {
    enterImplementPhase(dir, NEW_PHASE);
    enterImplementPhase(dir, LEGACY_PHASE);
    const blocked = runInProject(dir, "src/__tests__/a.test.ts");
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr.toString(), /tests are read-only/);
    assert.match(blocked.stderr.toString(), /\.gato\/phase/);
    assert.doesNotMatch(blocked.stderr.toString(), /\.superpowers/);
  }));

for (const { phaseFile, named, label } of phaseFileCases) {
  test(`the CLI blocks a worktree test edit when that worktree has ${label} = implement and the session started in the main checkout`, () =>
    withCheckouts(({ main, worktree }) => {
      enterImplementPhase(worktree, phaseFile);
      const blocked = runHook({
        sessionDir: main,
        cwd: main,
        filePath: join(worktree, "src/__tests__/a.test.ts"),
      });
      assert.equal(blocked.status, 2);
      assert.match(blocked.stderr.toString(), /tests are read-only/);
      assert.match(blocked.stderr.toString(), named);
    }));

  test(`the CLI allows a production edit in a worktree that has ${label} = implement`, () =>
    withCheckouts(({ main, worktree }) => {
      enterImplementPhase(worktree, phaseFile);
      assert.equal(
        runHook({
          sessionDir: main,
          cwd: main,
          filePath: join(worktree, "src/a.ts"),
        }).status,
        0,
      );
    }));

  test(`the CLI allows a main checkout test edit when only a nested worktree has ${label} = implement`, () =>
    withCheckouts(({ main, worktree }) => {
      enterImplementPhase(worktree, phaseFile);
      assert.equal(
        runHook({
          sessionDir: main,
          cwd: main,
          filePath: join(main, "src/__tests__/a.test.ts"),
        }).status,
        0,
      );
    }));

  test(`the CLI blocks a worktree test edit when the session start directory has ${label} = implement`, () =>
    withCheckouts(({ main, worktree }) => {
      enterImplementPhase(main, phaseFile);
      const blocked = runHook({
        sessionDir: main,
        cwd: worktree,
        filePath: join(worktree, "src/__tests__/a.test.ts"),
      });
      assert.equal(blocked.status, 2);
      assert.match(blocked.stderr.toString(), /tests are read-only/);
      assert.match(blocked.stderr.toString(), named);
    }));

  test(`the CLI allows a worktree test edit when only the enclosing main checkout has ${label} = implement and the session started in the worktree`, () =>
    withCheckouts(({ main, worktree }) => {
      enterImplementPhase(main, phaseFile);
      const result = runHook({
        sessionDir: worktree,
        cwd: worktree,
        filePath: join(worktree, "src/__tests__/a.test.ts"),
      });
      assert.equal(result.status, 0);
    }));

  test(`the CLI blocks a new test file reached through a directory symlink into a worktree that has ${label} = implement`, () =>
    withCheckouts(({ main, worktree }) => {
      enterImplementPhase(worktree, phaseFile);
      mkdirSync(join(worktree, "src"));
      const link = join(main, "..", "src-link");
      symlinkSync(join(worktree, "src"), link, "junction");
      const blocked = runHook({
        sessionDir: main,
        cwd: main,
        filePath: join(link, "__tests__/a.test.ts"),
      });
      assert.equal(blocked.status, 2);
      assert.match(blocked.stderr.toString(), /tests are read-only/);
      assert.match(blocked.stderr.toString(), named);
    }));
}

const BLOCKED_BY_GATO_PHASE =
  "Blocked: implementation phase (.gato/phase = implement), tests are read-only.\nIf a test is wrong or contradicts the spec, stop and report it instead of changing it.\n";

const withSubfolderRepo = (run) => {
  const root = mkdtempSync(join(tmpdir(), "protect tests "));
  const repo = join(realpathSync(root), "repo");
  const frontend = join(repo, "frontend");
  try {
    mkdirSync(join(repo, ".git"), { recursive: true });
    mkdirSync(join(frontend, ".gato"), { recursive: true });
    writeFileSync(
      join(frontend, ".gato", "state.json"),
      JSON.stringify({ modules: { core: { version: "0.109.4", files: {} } } }),
    );
    run({ repo, frontend });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

test("the CLI blocks a test edit in a subfolder project with .gato/phase = implement when the session started at the repository root", () =>
  withSubfolderRepo(({ repo, frontend }) => {
    enterImplementPhase(frontend, NEW_PHASE);
    const blocked = runHook({
      sessionDir: repo,
      cwd: repo,
      filePath: join(frontend, "src/x/__tests__/a.test.ts"),
    });
    assert.equal(blocked.status, 2);
    assert.equal(blocked.stderr.toString(), BLOCKED_BY_GATO_PHASE);
  }));

test("the CLI blocks a test edit in a subfolder project with .gato/phase = implement when the session started in the subfolder", () =>
  withSubfolderRepo(({ frontend }) => {
    enterImplementPhase(frontend, NEW_PHASE);
    const blocked = runHook({
      sessionDir: frontend,
      cwd: frontend,
      filePath: join(frontend, "src/x/__tests__/a.test.ts"),
    });
    assert.equal(blocked.status, 2);
    assert.equal(blocked.stderr.toString(), BLOCKED_BY_GATO_PHASE);
  }));

test("the CLI blocks a test edit in a subfolder project with only the legacy .superpowers/phase = implement when the session started at the repository root", () =>
  withSubfolderRepo(({ repo, frontend }) => {
    enterImplementPhase(frontend, LEGACY_PHASE);
    const blocked = runHook({
      sessionDir: repo,
      cwd: repo,
      filePath: join(frontend, "src/x/__tests__/a.test.ts"),
    });
    assert.equal(blocked.status, 2);
    assert.ok(
      blocked.stderr
        .toString()
        .startsWith(
          "Blocked: implementation phase (.superpowers/phase = implement)",
        ),
      blocked.stderr.toString(),
    );
  }));

test("the CLI allows a production edit in a subfolder project with .gato/phase = implement", () =>
  withSubfolderRepo(({ repo, frontend }) => {
    enterImplementPhase(frontend, NEW_PHASE);
    const result = runHook({
      sessionDir: repo,
      cwd: repo,
      filePath: join(frontend, "src/x/a.ts"),
    });
    assert.equal(result.status, 0);
    assert.equal(result.stderr.toString(), "");
  }));

test("the CLI allows a test edit outside every project when only the subfolder project has .gato/phase = implement", () =>
  withSubfolderRepo(({ repo, frontend }) => {
    enterImplementPhase(frontend, NEW_PHASE);
    const result = runHook({
      sessionDir: repo,
      cwd: repo,
      filePath: join(repo, "backend/tests/__tests__/x.test.ts"),
    });
    assert.equal(result.status, 0);
    assert.equal(result.stderr.toString(), "");
  }));

test("the CLI blocks a test edit outside every project when the repository root has .gato/phase = implement", () =>
  withSubfolderRepo(({ repo, frontend }) => {
    enterImplementPhase(repo, NEW_PHASE);
    const blocked = runHook({
      sessionDir: frontend,
      cwd: frontend,
      filePath: join(repo, "backend/tests/__tests__/x.test.ts"),
    });
    assert.equal(blocked.status, 2);
    assert.equal(blocked.stderr.toString(), BLOCKED_BY_GATO_PHASE);
  }));

const withRepoPhaseOutsideSession = (run) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "protect tests ")));
  const repo = join(root, "repo");
  const frontend = join(repo, "frontend");
  const elsewhere = join(root, "elsewhere");
  try {
    mkdirSync(join(repo, ".git"), { recursive: true });
    mkdirSync(join(frontend, ".gato"), { recursive: true });
    mkdirSync(elsewhere, { recursive: true });
    writeFileSync(
      join(frontend, ".gato", "state.json"),
      JSON.stringify({ modules: { core: { version: "0.109.4", files: {} } } }),
    );
    run({ repo, frontend, elsewhere });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

test("the CLI blocks a test edit in a subfolder project when the git root has .gato/phase = implement and the session started elsewhere", () =>
  withRepoPhaseOutsideSession(({ repo, frontend, elsewhere }) => {
    enterImplementPhase(repo, NEW_PHASE);
    const blocked = runHook({
      sessionDir: elsewhere,
      cwd: elsewhere,
      filePath: join(frontend, "src/x/__tests__/a.test.ts"),
    });
    assert.equal(blocked.status, 2);
    assert.equal(blocked.stderr.toString(), BLOCKED_BY_GATO_PHASE);
  }));

test("the CLI blocks a test edit in a subfolder project when the git root has only the legacy .superpowers/phase = implement and the session started elsewhere", () =>
  withRepoPhaseOutsideSession(({ repo, frontend, elsewhere }) => {
    enterImplementPhase(repo, LEGACY_PHASE);
    const blocked = runHook({
      sessionDir: elsewhere,
      cwd: elsewhere,
      filePath: join(frontend, "src/x/__tests__/a.test.ts"),
    });
    assert.equal(blocked.status, 2);
    assert.ok(
      blocked.stderr
        .toString()
        .startsWith(
          "Blocked: implementation phase (.superpowers/phase = implement)",
        ),
      blocked.stderr.toString(),
    );
  }));

test("the CLI allows a production edit in a subfolder project when the git root has .gato/phase = implement and the session started elsewhere", () =>
  withRepoPhaseOutsideSession(({ repo, frontend, elsewhere }) => {
    enterImplementPhase(repo, NEW_PHASE);
    const result = runHook({
      sessionDir: elsewhere,
      cwd: elsewhere,
      filePath: join(frontend, "src/x/a.ts"),
    });
    assert.equal(result.status, 0);
    assert.equal(result.stderr.toString(), "");
  }));

const runHookWithStdin = ({ stdin, sessionDir }) =>
  spawnSync(process.execPath, [hookScript], {
    cwd: sessionDir,
    input: stdin,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sessionDir },
    timeout: 10_000,
  });

test("the CLI blocks with the reason when .gato/phase is a folder", () =>
  withProjectDir((dir) => {
    mkdirSync(join(dir, ".gato", "phase"), { recursive: true });
    const result = runInProject(dir, "src/x/__tests__/a.test.ts");
    const stderr = result.stderr.toString();
    assert.equal(result.status, 2);
    assert.equal(result.stdout.toString(), "");
    assert.ok(
      stderr.startsWith("The protect-tests hook could not check this edit: "),
      stderr,
    );
    assert.match(stderr, /EISDIR/);
    assert.ok(stderr.endsWith(". Fix the cause, then edit again.\n"), stderr);
  }));

for (const stdin of ["not json", "null", "[]", '"x"']) {
  test(`the CLI blocks with the reason when its input is ${stdin}, which is not a JSON object`, () =>
    withProjectDir((dir) => {
      enterImplementPhase(dir, NEW_PHASE);
      const result = runHookWithStdin({ stdin, sessionDir: dir });
      assert.equal(result.status, 2);
      assert.equal(result.stdout.toString(), "");
      assert.equal(
        result.stderr.toString(),
        "The protect-tests hook could not check this edit: its input is not a JSON object. Fix the cause, then edit again.\n",
      );
    }));
}

for (const stdin of [
  "{}",
  '{"tool_input":{}}',
  '{"tool_name":"Edit","tool_input":{"file_path":42}}',
]) {
  test(`the CLI allows silently a JSON object without a string file path: ${stdin}`, () =>
    withProjectDir((dir) => {
      enterImplementPhase(dir, NEW_PHASE);
      const result = runHookWithStdin({ stdin, sessionDir: dir });
      assert.equal(result.status, 0);
      assert.equal(result.stdout.toString(), "");
      assert.equal(result.stderr.toString(), "");
    }));
}

test("recognises test paths in any letter case", () => {
  for (const path of [
    "src/x/__TESTS__/a.ts",
    "src/x/a.TEST.TS",
    "src/x/a.Spec.tsx",
    "E2E/a.ts",
  ]) {
    assert.equal(isTestPath(path), true, path);
  }
});

const caseInsensitiveTmp = (() => {
  const probe = mkdtempSync(join(tmpdir(), "case probe "));
  try {
    writeFileSync(join(probe, "probe"), "");
    return existsSync(join(probe, "PROBE"));
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
})();

test(
  "the CLI blocks a test edit given in another letter case in a subfolder project with .gato/phase = implement",
  { skip: !caseInsensitiveTmp && "the temporary folder is case-sensitive" },
  () =>
    withSubfolderRepo(({ repo, frontend }) => {
      enterImplementPhase(frontend, NEW_PHASE);
      mkdirSync(join(frontend, "src", "x", "__tests__"), { recursive: true });
      writeFileSync(join(frontend, "src", "x", "__tests__", "a.test.ts"), "");
      const blocked = runHook({
        sessionDir: repo,
        cwd: repo,
        filePath: join(repo, "FRONTEND", "src", "x", "__tests__", "a.test.ts"),
      });
      assert.equal(blocked.status, 2);
      assert.equal(blocked.stderr.toString(), BLOCKED_BY_GATO_PHASE);
    }),
);

test("the CLI resolves a relative test path against the input cwd, not the process folder", () =>
  withSubfolderRepo(({ repo, frontend }) => {
    enterImplementPhase(frontend, NEW_PHASE);
    const unrelated = mkdtempSync(join(tmpdir(), "protect tests unrelated "));
    try {
      const blocked = spawnSync(process.execPath, [hookScript], {
        cwd: unrelated,
        input: JSON.stringify({
          ...edit("src/x/__tests__/a.test.ts"),
          cwd: frontend,
        }),
        env: { ...process.env, CLAUDE_PROJECT_DIR: repo },
        timeout: 10_000,
      });
      assert.equal(blocked.status, 2);
      assert.equal(blocked.stderr.toString(), BLOCKED_BY_GATO_PHASE);
    } finally {
      rmSync(unrelated, { recursive: true, force: true });
    }
  }));

test(
  "the CLI blocks an edit of a test path that is a symlink to a production file",
  {
    skip:
      process.platform === "win32" && "symlinks need extra rights on Windows",
  },
  () =>
    withProjectDir((dir) => {
      enterImplementPhase(dir, NEW_PHASE);
      mkdirSync(join(dir, "src", "x"), { recursive: true });
      writeFileSync(join(dir, "src", "x", "lib.ts"), "export {};\n");
      symlinkSync("lib.ts", join(dir, "src", "x", "a.test.ts"));
      const blocked = runInProject(dir, "src/x/a.test.ts");
      assert.equal(blocked.status, 2);
      assert.equal(blocked.stderr.toString(), BLOCKED_BY_GATO_PHASE);
    }),
);

for (const subfolder of ["", "e2e", "e2e/", "e2e/fixtures"]) {
  test(`the CLI allows silently an empty file path in the implement phase with the input cwd "<folder>/${subfolder}"`, () =>
    withProjectDir((dir) => {
      enterImplementPhase(dir, NEW_PHASE);
      const cwd = join(dir, subfolder);
      mkdirSync(cwd, { recursive: true });
      const result = runHook({ sessionDir: dir, cwd, filePath: "" });
      assert.equal(result.status, 0);
      assert.equal(result.stdout.toString(), "");
      assert.equal(result.stderr.toString(), "");
    }));
}

test(
  "the CLI blocks an edit of a production path that is a symlink to a test file",
  {
    skip:
      process.platform === "win32" && "symlinks need extra rights on Windows",
  },
  () =>
    withProjectDir((dir) => {
      enterImplementPhase(dir, NEW_PHASE);
      mkdirSync(join(dir, "src", "x", "__tests__"), { recursive: true });
      writeFileSync(
        join(dir, "src", "x", "__tests__", "a.test.ts"),
        "export {};\n",
      );
      symlinkSync(
        join("__tests__", "a.test.ts"),
        join(dir, "src", "x", "lib.ts"),
      );
      const blocked = runInProject(dir, "src/x/lib.ts");
      assert.equal(blocked.status, 2);
      assert.equal(blocked.stderr.toString(), BLOCKED_BY_GATO_PHASE);
    }),
);

const skipOnWindows = {
  skip: process.platform === "win32" && "symlinks need extra rights on Windows",
};

const STATE_JSON = JSON.stringify({
  modules: { core: { version: "0.112.0", files: {} } },
});

const withCheckoutUnderE2e = (marker, run) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "protect tests ")));
  const app = join(root, "e2e", "app");
  try {
    mkdirSync(app, { recursive: true });
    if (marker === "state") {
      mkdirSync(join(app, ".gato"), { recursive: true });
      writeFileSync(join(app, ".gato", "state.json"), STATE_JSON);
    }
    if (marker === "git") {
      mkdirSync(join(app, ".git"), { recursive: true });
    }
    enterImplementPhase(app, NEW_PHASE);
    run({ root, app });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

for (const marker of ["state", "git"]) {
  const checkout =
    marker === "state" ? "a project with .gato/state.json" : "a git checkout";

  test(`the CLI allows a production edit in ${checkout} under a folder named e2e with .gato/phase = implement`, () =>
    withCheckoutUnderE2e(marker, ({ app }) => {
      const result = runInProject(app, "src/main.ts");
      assert.equal(result.status, 0);
      assert.equal(result.stderr.toString(), "");
    }));

  for (const testPath of [
    "e2e/helpers.ts",
    "e2e/x.spec.ts",
    "src/__tests__/a.ts",
    "src/a.test.ts",
  ]) {
    test(`the CLI blocks an edit of ${testPath} in ${checkout} under a folder named e2e with .gato/phase = implement`, () =>
      withCheckoutUnderE2e(marker, ({ app }) => {
        const blocked = runInProject(app, testPath);
        assert.equal(blocked.status, 2);
        assert.equal(blocked.stderr.toString(), BLOCKED_BY_GATO_PHASE);
      }));
  }
}

test(
  "the CLI blocks an edit of a production path that is a symlink to a test file in a project under a folder named e2e",
  skipOnWindows,
  () =>
    withCheckoutUnderE2e("state", ({ app }) => {
      mkdirSync(join(app, "src", "__tests__"), { recursive: true });
      writeFileSync(join(app, "src", "__tests__", "a.test.ts"), "export {};\n");
      symlinkSync(join("__tests__", "a.test.ts"), join(app, "src", "lib.ts"));
      const blocked = runInProject(app, "src/lib.ts");
      assert.equal(blocked.status, 2);
      assert.equal(blocked.stderr.toString(), BLOCKED_BY_GATO_PHASE);
    }),
);

test(
  "the CLI blocks an edit of a test path that is a symlink to a production file in a project under a folder named e2e",
  skipOnWindows,
  () =>
    withCheckoutUnderE2e("state", ({ app }) => {
      mkdirSync(join(app, "src", "x"), { recursive: true });
      writeFileSync(join(app, "src", "x", "lib.ts"), "export {};\n");
      symlinkSync("lib.ts", join(app, "src", "x", "a.test.ts"));
      const blocked = runInProject(app, "src/x/a.test.ts");
      assert.equal(blocked.status, 2);
      assert.equal(blocked.stderr.toString(), BLOCKED_BY_GATO_PHASE);
    }),
);

test("the CLI judges a production edit against its project under a folder named e2e, not against the git root", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "protect tests ")));
  const repo = join(root, "repo");
  const app = join(repo, "e2e", "app");
  try {
    mkdirSync(join(repo, ".git"), { recursive: true });
    mkdirSync(join(app, ".gato"), { recursive: true });
    writeFileSync(join(app, ".gato", "state.json"), STATE_JSON);
    enterImplementPhase(app, NEW_PHASE);
    const result = runHook({
      sessionDir: repo,
      cwd: repo,
      filePath: join(app, "src", "main.ts"),
    });
    assert.equal(result.status, 0);
    assert.equal(result.stderr.toString(), "");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const runWriteInProject = (dir, relativePath) =>
  spawnSync(process.execPath, [hookScript], {
    cwd: dir,
    input: JSON.stringify({
      tool_name: "Write",
      tool_input: {
        file_path: join(dir, relativePath),
        content: "export {};\n",
      },
      cwd: dir,
    }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
    timeout: 10_000,
  });

const withGitProjectInImplementPhase = (run) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "protect tests ")));
  const app = join(root, "app");
  try {
    mkdirSync(join(app, ".git"), { recursive: true });
    enterImplementPhase(app, NEW_PHASE);
    run({ root, app });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

test(
  "the CLI blocks a write to src/__tests__/helper.ts when src/__tests__ is a folder symlink to src/support",
  skipOnWindows,
  () =>
    withGitProjectInImplementPhase(({ app }) => {
      mkdirSync(join(app, "src", "support"), { recursive: true });
      symlinkSync("support", join(app, "src", "__tests__"), "junction");
      const blocked = runWriteInProject(app, "src/__tests__/helper.ts");
      assert.equal(blocked.status, 2);
      assert.equal(blocked.stderr.toString(), BLOCKED_BY_GATO_PHASE);
    }),
);

test(
  "the CLI blocks a write to e2e/global-setup.ts when e2e is a folder symlink to a folder outside the project",
  skipOnWindows,
  () =>
    withGitProjectInImplementPhase(({ root, app }) => {
      mkdirSync(join(root, "outside"), { recursive: true });
      symlinkSync(join(root, "outside"), join(app, "e2e"), "junction");
      const blocked = runWriteInProject(app, "e2e/global-setup.ts");
      assert.equal(blocked.status, 2);
      assert.equal(blocked.stderr.toString(), BLOCKED_BY_GATO_PHASE);
    }),
);

test("the CLI blocks a write inside __tests__ when a fixture repository below it has its own .git file", () =>
  withGitProjectInImplementPhase(({ app }) => {
    const fixtureRepo = join(app, "src", "x", "__tests__", "fixtures", "repo");
    mkdirSync(fixtureRepo, { recursive: true });
    writeFileSync(join(fixtureRepo, ".git"), "");
    const blocked = runWriteInProject(
      app,
      "src/x/__tests__/fixtures/repo/helper.ts",
    );
    assert.equal(blocked.status, 2);
    assert.equal(blocked.stderr.toString(), BLOCKED_BY_GATO_PHASE);
  }));

test(
  "the CLI blocks a write to src/lib.ts when it is a symlink to an e2e file of another git repository",
  skipOnWindows,
  () =>
    withGitProjectInImplementPhase(({ root, app }) => {
      const other = join(root, "other");
      mkdirSync(join(other, ".git"), { recursive: true });
      mkdirSync(join(other, "e2e"), { recursive: true });
      writeFileSync(join(other, "e2e", "helper.ts"), "export {};\n");
      mkdirSync(join(app, "src"), { recursive: true });
      symlinkSync(join(other, "e2e", "helper.ts"), join(app, "src", "lib.ts"));
      const blocked = runWriteInProject(app, "src/lib.ts");
      assert.equal(blocked.status, 2);
      assert.equal(blocked.stderr.toString(), BLOCKED_BY_GATO_PHASE);
    }),
);

test(
  "the CLI allows a write to src/shared/x.ts when src/shared is a folder symlink to src/lib in a project under a folder named e2e",
  skipOnWindows,
  () =>
    withCheckoutUnderE2e("state", ({ app }) => {
      mkdirSync(join(app, "src", "lib"), { recursive: true });
      symlinkSync("lib", join(app, "src", "shared"), "junction");
      const result = runWriteInProject(app, "src/shared/x.ts");
      assert.equal(result.status, 0);
      assert.equal(result.stderr.toString(), "");
    }),
);
