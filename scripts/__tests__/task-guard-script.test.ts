// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const tsx = path.join(repoRoot, "node_modules/.bin/tsx");
const script = path.join(repoRoot, "scripts/task-guard.ts");

const TIMEOUT = 60_000;
const TEST_FILE = "src/a/__tests__/x.test.ts";

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "task-guard-"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const isolatedEnv = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};

const isolation = [
  "-c",
  "commit.gpgsign=false",
  "-c",
  "tag.gpgsign=false",
  "-c",
  "core.hooksPath=/dev/null",
];

function git(...args: string[]) {
  const result = spawnSync("git", [...isolation, ...args], {
    cwd: dir,
    encoding: "utf8",
    env: isolatedEnv,
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
  return result.stdout.trim();
}

function write(file: string, content: string) {
  const target = path.join(dir, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}

function commit(message: string) {
  git("add", "-A");
  git(
    "-c",
    "user.name=Tester",
    "-c",
    "user.email=tester@example.com",
    "commit",
    "-m",
    message,
  );
  return git("rev-parse", "HEAD");
}

function repositoryWithTestsCommit() {
  git("init", "-q");
  write(TEST_FILE, "export const a = 1;\n");
  write("src/b.ts", "export const b = 1;\n");
  write("vitest.config.ts", "export default {};\n");
  return commit("tests");
}

function guard(...args: string[]) {
  return spawnSync(tsx, [script, ...args], {
    cwd: dir,
    encoding: "utf8",
    env: isolatedEnv,
  });
}

describe("task-guard script", () => {
  it(
    "exits 0 and reports no test changes when only production code changed",
    () => {
      const base = repositoryWithTestsCommit();
      write("src/b.ts", "export const b = 2;\n");
      commit("implementation");
      const result = guard("--base", base);
      expect(result.stdout).toContain(`No test files changed since ${base}`);
      expect(result.status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "exits 1 and prints a test file edited in a later commit",
    () => {
      const base = repositoryWithTestsCommit();
      write("src/b.ts", "export const b = 2;\n");
      write(TEST_FILE, "export const a = 2;\n");
      commit("implementation");
      const result = guard("--base", base);
      expect(result.stdout + result.stderr).toContain(TEST_FILE);
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "exits 1 for an uncommitted edit of a test file",
    () => {
      const base = repositoryWithTestsCommit();
      write(TEST_FILE, "export const a = 2;\n");
      const result = guard("--base", base);
      expect(result.stdout + result.stderr).toContain(TEST_FILE);
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "exits 1 for a staged but uncommitted edit of a test file",
    () => {
      const base = repositoryWithTestsCommit();
      write(TEST_FILE, "export const a = 2;\n");
      git("add", TEST_FILE);
      const result = guard("--base", base);
      expect(result.stdout + result.stderr).toContain(TEST_FILE);
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "exits 1 for an untracked new test file",
    () => {
      const base = repositoryWithTestsCommit();
      write("src/a/__tests__/new.test.ts", "export const n = 1;\n");
      const result = guard("--base", base);
      expect(result.stdout + result.stderr).toContain(
        "src/a/__tests__/new.test.ts",
      );
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "exits 1 and prints the old path when a test file is renamed to a non-test path",
    () => {
      const base = repositoryWithTestsCommit();
      git("mv", TEST_FILE, "src/a/x-old.ts");
      commit("rename");
      const result = guard("--base", base);
      expect(result.stdout + result.stderr).toContain(TEST_FILE);
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "exits 1 and prints the old path for an uncommitted rename of a test file",
    () => {
      const base = repositoryWithTestsCommit();
      git("mv", TEST_FILE, "src/a/x-old.ts");
      const result = guard("--base", base);
      expect(result.stdout + result.stderr).toContain(TEST_FILE);
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it.each(["src/ż.test.ts", "src/with space.test.ts"])(
    "exits 1 and prints %s with its real characters when committed after the base",
    (file) => {
      const base = repositoryWithTestsCommit();
      write(file, "export const n = 1;\n");
      commit("add test");
      const result = guard("--base", base);
      expect(result.stdout + result.stderr).toContain(file);
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it.each(["src/ż.test.ts", "src/with space.test.ts"])(
    "exits 1 and prints %s with its real characters when untracked",
    (file) => {
      const base = repositoryWithTestsCommit();
      write(file, "export const n = 1;\n");
      const result = guard("--base", base);
      expect(result.stdout + result.stderr).toContain(file);
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "exits 1 and prints a non-ASCII test path with its real characters when edited uncommitted",
    () => {
      git("init", "-q");
      write("src/ż.test.ts", "export const a = 1;\n");
      const base = commit("tests");
      write("src/ż.test.ts", "export const a = 2;\n");
      const result = guard("--base", base);
      expect(result.stdout + result.stderr).toContain("src/ż.test.ts");
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "exits 1 when a test edit is staged and the working tree is restored to the base content",
    () => {
      const base = repositoryWithTestsCommit();
      write(TEST_FILE, "export const a = 2;\n");
      git("add", TEST_FILE);
      write(TEST_FILE, "export const a = 1;\n");
      const result = guard("--base", base);
      expect(result.stdout + result.stderr).toContain(TEST_FILE);
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "exits 0 with a warning when only vitest.config.ts changed",
    () => {
      const base = repositoryWithTestsCommit();
      write("vitest.config.ts", "export default { test: {} };\n");
      commit("config");
      const result = guard("--base", base);
      expect(result.stdout).toContain(
        "needs a justification: vitest.config.ts",
      );
      expect(result.status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "exits 1 when a test and a lock-adjacent file both changed",
    () => {
      const base = repositoryWithTestsCommit();
      write("vitest.config.ts", "export default { test: {} };\n");
      write(TEST_FILE, "export const a = 3;\n");
      const result = guard("--base", base);
      expect(result.stdout + result.stderr).toContain(TEST_FILE);
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "exits 2 and asks for --base when it is missing",
    () => {
      repositoryWithTestsCommit();
      const result = guard();
      expect(result.stderr).toContain("--base <commit> is required");
      expect(result.status).toBe(2);
    },
    TIMEOUT,
  );

  it(
    "exits 2 and names an unknown commit",
    () => {
      repositoryWithTestsCommit();
      const result = guard("--base", "deadbeefdeadbeef");
      expect(result.stderr).toContain("deadbeefdeadbeef");
      expect(result.status).toBe(2);
    },
    TIMEOUT,
  );
});

describe("task:guard wiring", () => {
  it("is a package.json script running scripts/task-guard.ts", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(pkg.scripts["task:guard"]).toContain("scripts/task-guard.ts");
  });

  it("is listed in the AGENTS.md Commands block", () => {
    const agents = fs.readFileSync(path.join(repoRoot, "AGENTS.md"), "utf8");
    expect(agents).toMatch(/^npm run task:guard\b/m);
  });
});

describe("task-guard script in a project in a subfolder of the repository", () => {
  function guardIn(subfolder: string, ...args: string[]) {
    return spawnSync(tsx, [script, ...args], {
      cwd: path.join(dir, subfolder),
      encoding: "utf8",
      env: isolatedEnv,
    });
  }

  function subfolderRepositoryWithTestsCommit() {
    git("init", "-q");
    write("frontend/src/a/__tests__/b.test.ts", "export const b = 1;\n");
    write("frontend/src/a/c.ts", "export const c = 1;\n");
    write("backend/tests/__tests__/x.test.ts", "export const x = 1;\n");
    return commit("tests");
  }

  it(
    "exits 1 and prints a changed test file of the project relative to the project folder",
    () => {
      const base = subfolderRepositoryWithTestsCommit();
      write("frontend/src/a/__tests__/b.test.ts", "export const b = 2;\n");
      commit("implementation");

      const result = guardIn("frontend", "--base", base);

      expect(result.stdout).toBe(
        `Test file changed since ${base}: src/a/__tests__/b.test.ts\n`,
      );
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "exits 1 for an uncommitted edit of a test file of the project, relative to the project folder",
    () => {
      const base = subfolderRepositoryWithTestsCommit();
      write("frontend/src/a/__tests__/b.test.ts", "export const b = 2;\n");

      const result = guardIn("frontend", "--base", base);

      expect(result.stdout).toBe(
        `Test file changed since ${base}: src/a/__tests__/b.test.ts\n`,
      );
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "exits 0 when only a test file outside the project changed",
    () => {
      const base = subfolderRepositoryWithTestsCommit();
      write("backend/tests/__tests__/x.test.ts", "export const x = 2;\n");
      commit("backend");

      const result = guardIn("frontend", "--base", base);

      expect(result.stdout).toBe(`No test files changed since ${base}\n`);
      expect(result.status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "exits 0 when only a test file outside the project has an uncommitted or staged edit",
    () => {
      const base = subfolderRepositoryWithTestsCommit();
      write("backend/tests/__tests__/x.test.ts", "export const x = 2;\n");
      git("add", "backend/tests/__tests__/x.test.ts");
      write("backend/tests/__tests__/x.test.ts", "export const x = 3;\n");

      const result = guardIn("frontend", "--base", base);

      expect(result.stdout).toBe(`No test files changed since ${base}\n`);
      expect(result.status).toBe(0);
    },
    TIMEOUT,
  );
});
