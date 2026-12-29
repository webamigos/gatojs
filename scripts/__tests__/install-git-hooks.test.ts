// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { huskyInvocation } from "../install-git-hooks.mjs";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const script = path.join(repoRoot, "scripts/install-git-hooks.mjs");

const TIMEOUT = 60_000;

let root: string;

beforeEach(() => {
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "install-git-hooks-")),
  );
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function cleanEnv(extra: Record<string, string> = {}) {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !key.startsWith("GIT_") && key !== "HUSKY") {
      env[key] = value;
    }
  }
  return {
    ...env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CEILING_DIRECTORIES: path.dirname(root),
    XDG_CONFIG_HOME: path.join(root, "xdg"),
    ...extra,
  };
}

function git(cwd: string, ...args: string[]) {
  return spawnSync("git", args, { cwd, encoding: "utf8", env: cleanEnv() });
}

function makeProject(projectDir: string) {
  fs.mkdirSync(path.join(projectDir, ".husky"), { recursive: true });
  fs.writeFileSync(path.join(projectDir, ".husky/pre-commit"), "lint-staged\n");
  fs.writeFileSync(
    path.join(projectDir, "package.json"),
    '{"name":"app","private":true}\n',
  );
  fs.symlinkSync(
    path.join(repoRoot, "node_modules"),
    path.join(projectDir, "node_modules"),
  );
}

function install(cwd: string, extra: Record<string, string> = {}) {
  return spawnSync(process.execPath, [script], {
    cwd,
    encoding: "utf8",
    env: cleanEnv(extra),
    timeout: TIMEOUT,
  });
}

describe("huskyInvocation", () => {
  it("runs Husky with no argument in the current folder for a project at the repository root", () => {
    expect(huskyInvocation("", "/r")).toEqual({ cwd: ".", args: [] });
  });

  it("runs Husky at the repository root with the subfolder's .husky for a project in frontend/", () => {
    expect(huskyInvocation("frontend/", "/r")).toEqual({
      cwd: "/r",
      args: ["frontend/.husky"],
    });
  });

  it("runs Husky at the repository root with the nested subfolder's .husky for a project in apps/web/", () => {
    expect(huskyInvocation("apps/web/", "/r")).toEqual({
      cwd: "/r",
      args: ["apps/web/.husky"],
    });
  });
});

describe("scripts/install-git-hooks.mjs", () => {
  it(
    "sets core.hooksPath to .husky/_ for a project at the root of a repository",
    () => {
      const repo = path.join(root, "repo");
      fs.mkdirSync(repo);
      expect(git(repo, "init", "-q").status).toBe(0);
      makeProject(repo);

      const result = install(repo);

      expect(result.status).toBe(0);
      expect(git(repo, "config", "core.hooksPath").stdout).toBe(".husky/_\n");
      expect(fs.existsSync(path.join(repo, ".husky/_/pre-commit"))).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "sets core.hooksPath of the repository to frontend/.husky/_ for a project in frontend/",
    () => {
      const repo = path.join(root, "repo");
      const frontend = path.join(repo, "frontend");
      fs.mkdirSync(frontend, { recursive: true });
      expect(git(repo, "init", "-q").status).toBe(0);
      makeProject(frontend);

      const result = install(frontend);

      expect(result.status).toBe(0);
      expect(git(repo, "config", "core.hooksPath").stdout).toBe(
        "frontend/.husky/_\n",
      );
      expect(fs.existsSync(path.join(frontend, ".husky/_/pre-commit"))).toBe(
        true,
      );
      expect(fs.existsSync(path.join(repo, ".husky"))).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "exits 0 and says the hooks are not installed outside a git repository",
    () => {
      const project = path.join(root, "app");
      fs.mkdirSync(project);
      makeProject(project);

      const result = install(project);

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        "No git repository: git hooks are not installed.\n",
      );
      expect(fs.existsSync(path.join(project, ".husky/_"))).toBe(false);
    },
    TIMEOUT,
  );

  it.each([
    ["at the repository root", ""],
    ["in frontend/", "frontend"],
  ])(
    "leaves core.hooksPath unset with HUSKY=0 for a project %s",
    (_label, subfolder) => {
      const repo = path.join(root, "repo");
      const project = path.join(repo, subfolder);
      fs.mkdirSync(project, { recursive: true });
      expect(git(repo, "init", "-q").status).toBe(0);
      makeProject(project);

      const result = install(project, { HUSKY: "0" });

      expect(result.status).toBe(0);
      const hooksPath = git(repo, "config", "core.hooksPath");
      expect(hooksPath.status).toBe(1);
      expect(hooksPath.stdout).toBe("");
    },
    TIMEOUT,
  );
});

describe("prepare script", () => {
  it("installs the git hooks with scripts/install-git-hooks.mjs", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(pkg.scripts.prepare).toBe("node scripts/install-git-hooks.mjs");
  });
});
