import assert from "node:assert/strict";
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
import * as projectDir from "./project-dir.mjs";

const { gitRootOf, projectDirOf, phaseDirOf } = projectDir;

const STATE = JSON.stringify({
  modules: {
    core: {
      version: "0.109.4",
      files: { "src/shared/lib/audit.ts": "0f1e" },
    },
  },
});

const writeFile = (root, relativePath, content) => {
  mkdirSync(dirname(join(root, relativePath)), { recursive: true });
  writeFileSync(join(root, relativePath), content);
};

const withRoot = (run) => {
  const root = mkdtempSync(join(tmpdir(), "project dir "));
  try {
    run({ root, real: realpathSync(root) });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const withSubfolderRepo = (run) =>
  withRoot(({ root, real }) => {
    mkdirSync(join(root, "repo", ".git"), { recursive: true });
    writeFile(root, "repo/frontend/.gato/state.json", STATE);
    writeFile(root, "repo/frontend/src/shared/lib/audit.ts", "export {};\n");
    writeFile(root, "repo/backend/app/main.py", "print(1)\n");
    run({ root, real });
  });

const withWorktree = (run) =>
  withRoot(({ root, real }) => {
    const main = join(root, "main");
    const worktree = join(main, ".claude", "worktrees", "task");
    mkdirSync(join(main, ".git", "worktrees", "task"), { recursive: true });
    mkdirSync(worktree, { recursive: true });
    writeFileSync(
      join(worktree, ".git"),
      `gitdir: ${join(main, ".git", "worktrees", "task")}\n`,
    );
    writeFile(worktree, "src/a.ts", "export {};\n");
    run({ root, real });
  });

test("the module exports gitRootOf, projectDirOf and phaseDirOf as functions", () => {
  assert.equal(typeof projectDir.gitRootOf, "function");
  assert.equal(typeof projectDir.projectDirOf, "function");
  assert.equal(typeof projectDir.phaseDirOf, "function");
});

test("gitRootOf returns the real path of the nearest folder with a .git folder", () =>
  withSubfolderRepo(({ root, real }) => {
    assert.equal(
      gitRootOf(join(root, "repo/frontend/src/shared/lib/audit.ts")),
      join(real, "repo"),
    );
    assert.equal(
      gitRootOf(join(root, "repo/backend/app/main.py")),
      join(real, "repo"),
    );
  }));

test("gitRootOf treats a worktree's .git file as the git root", () =>
  withWorktree(({ root, real }) => {
    assert.equal(
      gitRootOf(join(root, "main/.claude/worktrees/task/src/a.ts")),
      join(real, "main/.claude/worktrees/task"),
    );
  }));

test("gitRootOf returns null for a file with no git folder above it", () =>
  withRoot(({ root }) => {
    writeFile(root, "app/src/a.ts", "export {};\n");
    assert.equal(gitRootOf(join(root, "app/src/a.ts")), null);
  }));

test("gitRootOf resolves a symlinked folder before looking for .git", () =>
  withSubfolderRepo(({ root, real }) => {
    symlinkSync(join(root, "repo/frontend"), join(root, "link"), "junction");
    assert.equal(
      gitRootOf(join(root, "link/src/shared/lib/audit.ts")),
      join(real, "repo"),
    );
  }));

test("gitRootOf finds the git root of a file in a folder that does not exist yet", () =>
  withSubfolderRepo(({ root, real }) => {
    assert.equal(
      gitRootOf(join(root, "repo/frontend/src/new-dir/deep/new-file.ts")),
      join(real, "repo"),
    );
  }));

test("projectDirOf returns the subfolder that holds .gato/state.json below the git root", () =>
  withSubfolderRepo(({ root, real }) => {
    assert.equal(
      projectDirOf(join(root, "repo/frontend/src/shared/lib/audit.ts")),
      join(real, "repo/frontend"),
    );
  }));

test("projectDirOf returns the project for its own .gato/state.json", () =>
  withSubfolderRepo(({ root, real }) => {
    assert.equal(
      projectDirOf(join(root, "repo/frontend/.gato/state.json")),
      join(real, "repo/frontend"),
    );
  }));

test("projectDirOf returns the project folder itself when given the project folder", () =>
  withSubfolderRepo(({ root, real }) => {
    assert.equal(
      projectDirOf(join(root, "repo/frontend")),
      join(real, "repo/frontend"),
    );
  }));

test("projectDirOf returns null for a file outside every GatoJS project in the repository", () =>
  withSubfolderRepo(({ root }) => {
    assert.equal(projectDirOf(join(root, "repo/backend/app/main.py")), null);
  }));

test("projectDirOf returns the project for a file in a folder that does not exist yet", () =>
  withSubfolderRepo(({ root, real }) => {
    assert.equal(
      projectDirOf(join(root, "repo/frontend/src/new-dir/new-file.ts")),
      join(real, "repo/frontend"),
    );
  }));

test("projectDirOf returns the git root when .gato/state.json sits at the git root", () =>
  withRoot(({ root, real }) => {
    mkdirSync(join(root, "repo", ".git"), { recursive: true });
    writeFile(root, "repo/.gato/state.json", STATE);
    writeFile(root, "repo/src/shared/lib/audit.ts", "export {};\n");
    assert.equal(
      projectDirOf(join(root, "repo/src/shared/lib/audit.ts")),
      join(real, "repo"),
    );
  }));

test("projectDirOf prefers the outermost state over a fixture's state nested inside the repository", () =>
  withRoot(({ root, real }) => {
    mkdirSync(join(root, "repo", ".git"), { recursive: true });
    writeFile(root, "repo/.gato/state.json", STATE);
    writeFile(root, "repo/packages/cli/fixtures/app/.gato/state.json", STATE);
    writeFile(
      root,
      "repo/packages/cli/fixtures/app/src/shared/lib/audit.ts",
      "export {};\n",
    );
    assert.equal(
      projectDirOf(
        join(root, "repo/packages/cli/fixtures/app/src/shared/lib/audit.ts"),
      ),
      join(real, "repo"),
    );
  }));

test("projectDirOf returns a fixture's folder when the repository has no state of its own", () =>
  withRoot(({ root, real }) => {
    mkdirSync(join(root, "repo", ".git"), { recursive: true });
    writeFile(root, "repo/packages/cli/fixtures/app/.gato/state.json", STATE);
    assert.equal(
      projectDirOf(
        join(root, "repo/packages/cli/fixtures/app/src/shared/lib/audit.ts"),
      ),
      join(real, "repo/packages/cli/fixtures/app"),
    );
  }));

test("projectDirOf ignores a .gato/state.json above the git root", () =>
  withRoot(({ root }) => {
    writeFile(root, ".gato/state.json", STATE);
    mkdirSync(join(root, "repo", ".git"), { recursive: true });
    writeFile(root, "repo/src/shared/lib/audit.ts", "export {};\n");
    assert.equal(
      projectDirOf(join(root, "repo/src/shared/lib/audit.ts")),
      null,
    );
  }));

test("projectDirOf ignores a state above the git root even when a subfolder has its own", () =>
  withRoot(({ root, real }) => {
    writeFile(root, ".gato/state.json", STATE);
    mkdirSync(join(root, "repo", ".git"), { recursive: true });
    writeFile(root, "repo/frontend/.gato/state.json", STATE);
    assert.equal(
      projectDirOf(join(root, "repo/frontend/src/a.ts")),
      join(real, "repo/frontend"),
    );
  }));

test("projectDirOf stops at a worktree's .git file and ignores the main checkout's state", () =>
  withWorktree(({ root, real }) => {
    writeFile(root, "main/.gato/state.json", STATE);
    writeFile(root, "main/.claude/worktrees/task/.gato/state.json", STATE);
    assert.equal(
      projectDirOf(join(root, "main/.claude/worktrees/task/src/a.ts")),
      join(real, "main/.claude/worktrees/task"),
    );
  }));

test("projectDirOf returns null in a worktree without state even when the main checkout has one", () =>
  withWorktree(({ root }) => {
    writeFile(root, "main/.gato/state.json", STATE);
    assert.equal(
      projectDirOf(join(root, "main/.claude/worktrees/task/src/a.ts")),
      null,
    );
  }));

test("projectDirOf resolves a symlinked path to the real project folder", () =>
  withSubfolderRepo(({ root, real }) => {
    symlinkSync(join(root, "repo/frontend"), join(root, "link"), "junction");
    assert.equal(
      projectDirOf(join(root, "link/src/shared/lib/audit.ts")),
      join(real, "repo/frontend"),
    );
  }));

test("projectDirOf finds a project with state outside any git working copy", () =>
  withRoot(({ root, real }) => {
    writeFile(root, "app/.gato/state.json", STATE);
    writeFile(root, "app/src/a.ts", "export {};\n");
    assert.equal(projectDirOf(join(root, "app/src/a.ts")), join(real, "app"));
    assert.equal(projectDirOf(join(root, "app")), join(real, "app"));
  }));

test("phaseDirOf returns the project folder of a file in a subfolder project", () =>
  withSubfolderRepo(({ root, real }) => {
    assert.equal(
      phaseDirOf(join(root, "repo/frontend/src/x/__tests__/a.test.ts")),
      join(real, "repo/frontend"),
    );
  }));

test("phaseDirOf falls back to the git root for a file outside every project", () =>
  withSubfolderRepo(({ root, real }) => {
    assert.equal(
      phaseDirOf(join(root, "repo/backend/tests/__tests__/x.test.ts")),
      join(real, "repo"),
    );
  }));

test("phaseDirOf falls back to the worktree for a worktree without state", () =>
  withWorktree(({ root, real }) => {
    assert.equal(
      phaseDirOf(join(root, "main/.claude/worktrees/task/src/a.ts")),
      join(real, "main/.claude/worktrees/task"),
    );
  }));

test("phaseDirOf returns null without a project and without a git root", () =>
  withRoot(({ root }) => {
    writeFile(root, "app/src/a.ts", "export {};\n");
    assert.equal(phaseDirOf(join(root, "app/src/a.ts")), null);
  }));

test("projectDirOf does not count a .gato folder without state.json at the git root as a project", () =>
  withSubfolderRepo(({ root, real }) => {
    writeFile(root, "repo/.gato/phase", "implement\n");
    assert.equal(
      projectDirOf(join(root, "repo/frontend/src/a.ts")),
      join(real, "repo/frontend"),
    );
    assert.equal(projectDirOf(join(root, "repo/backend/app/main.py")), null);
  }));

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
  "realPathOf returns the on-disk letter case of a path given in another case",
  { skip: !caseInsensitiveTmp && "the temporary folder is case-sensitive" },
  () =>
    withRoot(({ root, real }) => {
      mkdirSync(join(root, "repo", "frontend", "src"), { recursive: true });
      assert.equal(
        projectDir.realPathOf(join(root, "REPO", "frontend", "src", "a.ts")),
        join(real, "repo", "frontend", "src", "a.ts"),
      );
    }),
);

const withRealRoot = (run) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "project relative ")));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const skipOnWindows = {
  skip: process.platform === "win32" && "symlinks need extra rights on Windows",
};

test("the module exports projectRelativePath as a function", () => {
  assert.equal(typeof projectDir.projectRelativePath, "function");
});

test("projectRelativePath gives the path relative to the project that holds .gato/state.json, not to the fallback folder", () =>
  withRealRoot((root) => {
    writeFile(root, "generated/app/.gato/state.json", STATE);
    assert.equal(
      projectDir.projectRelativePath(
        join(root, "generated/app/src/a.ts"),
        root,
      ),
      "src/a.ts",
    );
  }));

test("projectRelativePath gives the path relative to the project below the git root, not to the git root", () =>
  withRealRoot((root) => {
    mkdirSync(join(root, "repo", ".git"), { recursive: true });
    writeFile(root, "repo/generated/app/.gato/state.json", STATE);
    assert.equal(
      projectDir.projectRelativePath(
        join(root, "repo/generated/app/src/a.ts"),
        join(root, "repo"),
      ),
      "src/a.ts",
    );
  }));

test("projectRelativePath gives the path relative to the git root when no project holds the file", () =>
  withRealRoot((root) => {
    mkdirSync(join(root, "generated", "app", ".git"), { recursive: true });
    assert.equal(
      projectDir.projectRelativePath(
        join(root, "generated/app/src/a.ts"),
        root,
      ),
      "src/a.ts",
    );
  }));

test("projectRelativePath gives the path relative to the fallback folder without a project and a git root", () =>
  withRealRoot((root) => {
    mkdirSync(join(root, "generated", "app"), { recursive: true });
    assert.equal(
      projectDir.projectRelativePath(
        join(root, "generated/app/src/a.ts"),
        join(root, "generated/app"),
      ),
      "src/a.ts",
    );
  }));

test("projectRelativePath gives only the file name of a path outside its root", () =>
  withRealRoot((root) => {
    mkdirSync(join(root, "app"), { recursive: true });
    mkdirSync(join(root, "generated"), { recursive: true });
    assert.equal(
      projectDir.projectRelativePath(
        join(root, "generated/x.ts"),
        join(root, "app"),
      ),
      "x.ts",
    );
  }));

test(
  "projectRelativePath keeps the name of a symlink instead of its target",
  skipOnWindows,
  () =>
    withRealRoot((root) => {
      writeFile(root, "generated/app/.gato/state.json", STATE);
      writeFile(root, "generated/app/src/components/ui/a.ts", "export {};\n");
      symlinkSync(
        join("components", "ui", "a.ts"),
        join(root, "generated/app/src/link.ts"),
      );
      assert.equal(
        projectDir.projectRelativePath(
          join(root, "generated/app/src/link.ts"),
          root,
        ),
        "src/link.ts",
      );
    }),
);

test(
  "projectRelativePath gives the same path through a folder symlink as through the real folder",
  skipOnWindows,
  () =>
    withRealRoot((root) => {
      writeFile(root, "real/generated/app/.gato/state.json", STATE);
      writeFile(root, "real/plain/src/a.ts", "export {};\n");
      symlinkSync(join(root, "real"), join(root, "link"), "junction");
      assert.equal(
        projectDir.projectRelativePath(
          join(root, "link/generated/app/src/a.ts"),
          join(root, "real"),
        ),
        "src/a.ts",
      );
      assert.equal(
        projectDir.projectRelativePath(
          join(root, "link/plain/src/a.ts"),
          join(root, "real/plain"),
        ),
        "src/a.ts",
      );
      assert.equal(
        projectDir.projectRelativePath(
          join(root, "real/plain/src/a.ts"),
          join(root, "link/plain"),
        ),
        "src/a.ts",
      );
    }),
);

test("the module exports projectRelativePaths and pathsInside as functions", () => {
  assert.equal(typeof projectDir.projectRelativePaths, "function");
  assert.equal(typeof projectDir.pathsInside, "function");
});

test(
  "projectRelativePaths gives the typed form and the real form of a path through a folder symlink inside the project",
  skipOnWindows,
  () =>
    withRealRoot((root) => {
      writeFile(root, "p/.gato/state.json", STATE);
      mkdirSync(join(root, "p", "src", "real-dir"), { recursive: true });
      symlinkSync("real-dir", join(root, "p", "src", "link-dir"), "junction");
      assert.deepEqual(
        projectDir.projectRelativePaths(
          join(root, "p/src/link-dir/a.ts"),
          root,
        ),
        ["src/link-dir/a.ts", "src/real-dir/a.ts"],
      );
    }),
);

test(
  "projectRelativePaths gives the same project-relative path in both forms through a symlink to the project folder",
  skipOnWindows,
  () =>
    withRealRoot((root) => {
      writeFile(root, "p/.gato/state.json", STATE);
      mkdirSync(join(root, "p", "src"), { recursive: true });
      symlinkSync(join(root, "p"), join(root, "alias"), "junction");
      assert.deepEqual(
        projectDir.projectRelativePaths(join(root, "alias/src/a.ts"), root),
        ["src/a.ts", "src/a.ts"],
      );
    }),
);

test("projectRelativePaths gives the path relative to a nested .git below __tests__ in both forms", () =>
  withRealRoot((root) => {
    mkdirSync(join(root, "p", ".git"), { recursive: true });
    mkdirSync(join(root, "p", "src", "__tests__", "repo", ".git"), {
      recursive: true,
    });
    assert.deepEqual(
      projectDir.projectRelativePaths(
        join(root, "p/src/__tests__/repo/h.ts"),
        root,
      ),
      ["h.ts", "h.ts"],
    );
  }));

test("pathsInside gives the path relative to the folder even when a nested .git lies between them", () =>
  withRealRoot((root) => {
    mkdirSync(join(root, "p", ".git"), { recursive: true });
    mkdirSync(join(root, "p", "src", "__tests__", "repo", ".git"), {
      recursive: true,
    });
    const forms = projectDir.pathsInside(
      join(root, "p"),
      join(root, "p/src/__tests__/repo/h.ts"),
    );
    assert.ok(forms.includes("src/__tests__/repo/h.ts"), String(forms));
  }));

test("pathsInside gives no form for a path outside the folder", () =>
  withRealRoot((root) => {
    mkdirSync(join(root, "p"), { recursive: true });
    mkdirSync(join(root, "q"), { recursive: true });
    assert.deepEqual(
      projectDir.pathsInside(join(root, "p"), join(root, "q/a.ts")),
      [],
    );
  }));

test(
  "pathsInside gives the path relative to a folder reached through a folder symlink",
  skipOnWindows,
  () =>
    withRealRoot((root) => {
      mkdirSync(join(root, "p", "src", "__tests__"), { recursive: true });
      symlinkSync(join(root, "p"), join(root, "alias"), "junction");
      const forms = projectDir.pathsInside(
        join(root, "alias"),
        join(root, "p/src/__tests__/a.ts"),
      );
      assert.ok(forms.includes("src/__tests__/a.ts"), String(forms));
    }),
);

test(
  "pathsInside gives the typed and the real form of a path through a folder symlink inside the folder",
  skipOnWindows,
  () =>
    withRealRoot((root) => {
      mkdirSync(join(root, "p", "src", "__tests__"), { recursive: true });
      symlinkSync("__tests__", join(root, "p", "src", "link"), "junction");
      const forms = projectDir.pathsInside(
        join(root, "p"),
        join(root, "p/src/link/a.ts"),
      );
      assert.ok(forms.includes("src/link/a.ts"), String(forms));
      assert.ok(forms.includes("src/__tests__/a.ts"), String(forms));
    }),
);
