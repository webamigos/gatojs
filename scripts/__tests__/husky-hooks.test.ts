// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const huskyBin = path.join(repoRoot, "node_modules/husky/bin.js");

const TIMEOUT = 60_000;

let root: string;
let repo: string;
let log: string;

beforeEach(() => {
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "husky-hooks-")),
  );
  repo = path.join(root, "repo");
  log = path.join(root, "calls.log");
  fs.mkdirSync(repo);
  fs.writeFileSync(log, "");
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function cleanEnv() {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith("GIT_") || key === "HUSKY") {
      delete env[key];
    }
  }
  return {
    ...env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CEILING_DIRECTORIES: root,
    GIT_AUTHOR_NAME: "Tester",
    GIT_AUTHOR_EMAIL: "tester@example.com",
    GIT_COMMITTER_NAME: "Tester",
    GIT_COMMITTER_EMAIL: "tester@example.com",
    XDG_CONFIG_HOME: path.join(root, "xdg"),
    HOME: path.join(root, "home"),
    npm_config_cache: path.join(os.homedir(), ".npm"),
  };
}

function git(...args: string[]) {
  return spawnSync(
    "git",
    ["-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args],
    { cwd: repo, encoding: "utf8", env: cleanEnv(), timeout: TIMEOUT },
  );
}

function gitOk(...args: string[]) {
  const result = git(...args);
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
  return result.stdout.trim();
}

function write(file: string, content: string, mode?: number) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  if (mode !== undefined) {
    fs.chmodSync(file, mode);
  }
}

function fakeBin(project: string, name: string, exitCode: number) {
  write(
    path.join(project, "node_modules/.bin", name),
    `#!/bin/sh\nprintf '%s|%s|%s\\n' '${name}' "$(pwd -P)" "$*" >> '${log}'\nexit ${exitCode}\n`,
    0o755,
  );
}

function makeLayout(subfolder: string, { lintStagedExit = 0 } = {}) {
  const project = path.join(repo, subfolder);
  gitOk("init", "-q", "-b", "main");
  for (const hook of ["pre-commit", "commit-msg"]) {
    write(
      path.join(project, ".husky", hook),
      fs.readFileSync(path.join(repoRoot, ".husky", hook), "utf8"),
    );
  }
  write(path.join(project, "package.json"), '{"name":"app","private":true}\n');
  fakeBin(project, "lint-staged", lintStagedExit);
  fakeBin(project, "commitlint", 0);
  write(path.join(repo, ".gitignore"), "node_modules\n");
  write(path.join(repo, "backend/app/main.py"), "print(1)\n");
  gitOk("add", "-A");
  gitOk("commit", "-q", "--no-verify", "-m", "base");
  const prefix = subfolder === "" ? [] : [`${subfolder}/.husky`];
  const installed = spawnSync(process.execPath, [huskyBin, ...prefix], {
    cwd: repo,
    encoding: "utf8",
    env: cleanEnv(),
  });
  if (installed.status !== 0) {
    throw new Error(`husky failed: ${installed.stderr}`);
  }
  write(path.join(project, "src/a.ts"), "export const a = 1;\n");
  gitOk("add", "-A");
  return project;
}

function calls() {
  return fs
    .readFileSync(log, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => {
      const [name, cwd, args] = line.split("|");
      return { name, cwd, args };
    });
}

describe("the shipped git hooks in a project in a subfolder of the repository", () => {
  it(
    "run lint-staged and commitlint in the project folder with the absolute message path",
    () => {
      const frontend = makeLayout("frontend");

      const result = git("commit", "-q", "-m", "feat: add a");

      expect(result.status).toBe(0);
      expect(calls()).toEqual([
        { name: "lint-staged", cwd: frontend, args: "" },
        {
          name: "commitlint",
          cwd: frontend,
          args: `--edit ${repo}/.git/COMMIT_EDITMSG`,
        },
      ]);
    },
    TIMEOUT,
  );

  it(
    "stop the commit when lint-staged fails in the project folder",
    () => {
      const frontend = makeLayout("frontend", { lintStagedExit: 1 });
      const before = gitOk("rev-parse", "HEAD");

      const result = git("commit", "-q", "-m", "feat: add a");

      expect(result.status).not.toBe(0);
      expect(gitOk("rev-parse", "HEAD")).toBe(before);
      expect(gitOk("rev-list", "--count", "HEAD")).toBe("1");
      expect(calls()).toEqual([
        { name: "lint-staged", cwd: frontend, args: "" },
      ]);
    },
    TIMEOUT,
  );
});

describe("the shipped git hooks in a project at the repository root", () => {
  it(
    "run lint-staged at the root and commitlint with the absolute message path",
    () => {
      makeLayout("");

      const result = git("commit", "-q", "-m", "feat: add a");

      expect(result.status).toBe(0);
      expect(calls()).toEqual([
        { name: "lint-staged", cwd: repo, args: "" },
        {
          name: "commitlint",
          cwd: repo,
          args: `--edit ${repo}/.git/COMMIT_EDITMSG`,
        },
      ]);
    },
    TIMEOUT,
  );
});

describe("the shipped commit-msg hook", () => {
  it(
    "passes a Windows absolute message path to commitlint unchanged",
    () => {
      const frontend = path.join(repo, "frontend");
      write(
        path.join(frontend, ".husky/commit-msg"),
        fs.readFileSync(path.join(repoRoot, ".husky/commit-msg"), "utf8"),
      );
      write(
        path.join(frontend, "package.json"),
        '{"name":"app","private":true}\n',
      );
      fakeBin(frontend, "commitlint", 0);

      const result = spawnSync(
        "sh",
        [path.join(frontend, ".husky/commit-msg"), "C:/r/.git/COMMIT_EDITMSG"],
        { cwd: repo, encoding: "utf8", env: cleanEnv(), timeout: TIMEOUT },
      );

      expect(result.status).toBe(0);
      expect(calls()).toEqual([
        {
          name: "commitlint",
          cwd: frontend,
          args: "--edit C:/r/.git/COMMIT_EDITMSG",
        },
      ]);
    },
    TIMEOUT,
  );
});

describe("the shipped commit-msg hook in a linked worktree", () => {
  it(
    "passes a POSIX absolute message path to commitlint unchanged",
    () => {
      const frontend = path.join(repo, "frontend");
      const message = `${repo}/.git/worktrees/wt/COMMIT_EDITMSG`;
      write(
        path.join(frontend, ".husky/commit-msg"),
        fs.readFileSync(path.join(repoRoot, ".husky/commit-msg"), "utf8"),
      );
      write(
        path.join(frontend, "package.json"),
        '{"name":"app","private":true}\n',
      );
      fakeBin(frontend, "commitlint", 0);

      const result = spawnSync(
        "sh",
        [path.join(frontend, ".husky/commit-msg"), message],
        { cwd: repo, encoding: "utf8", env: cleanEnv(), timeout: TIMEOUT },
      );

      expect(result.status).toBe(0);
      expect(calls()).toEqual([
        { name: "commitlint", cwd: frontend, args: `--edit ${message}` },
      ]);
    },
    TIMEOUT,
  );
});
