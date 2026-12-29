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

describe("scripts/install-git-hooks.mjs with core.hooksPath already set", () => {
  const OTHER_HOOKS =
    'core.hooksPath is already set to ".githooks"; git hooks are not installed. Unset it (git config --unset core.hooksPath) to let GatoJS install them.\n';

  it.each([
    ["at the repository root", ""],
    ["in frontend/", "frontend"],
  ])(
    "keeps another core.hooksPath and says how to unset it for a project %s",
    (_label, subfolder) => {
      const repo = path.join(root, "repo");
      const project = path.join(repo, subfolder);
      fs.mkdirSync(project, { recursive: true });
      expect(git(repo, "init", "-q").status).toBe(0);
      expect(git(repo, "config", "core.hooksPath", ".githooks").status).toBe(0);
      makeProject(project);

      const result = install(project);

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(OTHER_HOOKS);
      expect(git(repo, "config", "core.hooksPath").stdout).toBe(".githooks\n");
      expect(fs.existsSync(path.join(project, ".husky/_"))).toBe(false);
    },
    TIMEOUT,
  );

  it.each([
    ["at the repository root", "", ".husky/_"],
    ["in frontend/", "frontend", "frontend/.husky/_"],
  ])(
    "installs as usual when core.hooksPath already holds its own value for a project %s",
    (_label, subfolder, hooksPath) => {
      const repo = path.join(root, "repo");
      const project = path.join(repo, subfolder);
      fs.mkdirSync(project, { recursive: true });
      expect(git(repo, "init", "-q").status).toBe(0);
      expect(git(repo, "config", "core.hooksPath", hooksPath).status).toBe(0);
      makeProject(project);

      const result = install(project);

      expect(result.status).toBe(0);
      expect(result.stdout).not.toContain("already set");
      expect(git(repo, "config", "core.hooksPath").stdout).toBe(
        `${hooksPath}\n`,
      );
      expect(fs.existsSync(path.join(project, ".husky/_/pre-commit"))).toBe(
        true,
      );
    },
    TIMEOUT,
  );
});

describe("scripts/install-git-hooks.mjs with core.hooksPath only in the global git config", () => {
  it(
    "installs the hooks in the repository's own config",
    () => {
      const repo = path.join(root, "repo");
      fs.mkdirSync(repo);
      const globalConfig = path.join(root, "global.gitconfig");
      fs.writeFileSync(globalConfig, "[core]\n\thooksPath = /x/hooks\n");
      expect(git(repo, "init", "-q").status).toBe(0);
      makeProject(repo);

      const result = install(repo, { GIT_CONFIG_GLOBAL: globalConfig });

      expect(result.status).toBe(0);
      expect(git(repo, "config", "--local", "core.hooksPath").stdout).toBe(
        ".husky/_\n",
      );
      expect(fs.existsSync(path.join(repo, ".husky/_/pre-commit"))).toBe(true);
    },
    TIMEOUT,
  );
});

describe("scripts/install-git-hooks.mjs without husky", () => {
  it.each([
    ["no node_modules folder", false],
    ["a node_modules folder without husky", true],
  ])(
    "exits 0 and says husky is not installed with %s",
    (_label, withNodeModules) => {
      const repo = path.join(root, "repo");
      fs.mkdirSync(path.join(repo, ".husky"), { recursive: true });
      fs.mkdirSync(path.join(repo, "scripts"));
      fs.copyFileSync(script, path.join(repo, "scripts/install-git-hooks.mjs"));
      fs.writeFileSync(
        path.join(repo, "package.json"),
        '{"name":"app","private":true}\n',
      );
      if (withNodeModules) {
        fs.mkdirSync(path.join(repo, "node_modules/other"), {
          recursive: true,
        });
      }
      expect(git(repo, "init", "-q").status).toBe(0);

      const result = spawnSync(
        process.execPath,
        [path.join(repo, "scripts/install-git-hooks.mjs")],
        {
          cwd: repo,
          encoding: "utf8",
          env: { ...cleanEnv(), NODE_PATH: "" },
          timeout: TIMEOUT,
        },
      );

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        "husky is not installed: git hooks are not installed.\n",
      );
      const hooksPath = git(repo, "config", "core.hooksPath");
      expect(hooksPath.status).toBe(1);
      expect(hooksPath.stdout).toBe("");
    },
    TIMEOUT,
  );
});

describe("scripts/install-git-hooks.mjs when Husky cannot install", () => {
  it(
    "exits non-zero when frontend/.husky is a regular file",
    () => {
      const repo = path.join(root, "repo");
      const frontend = path.join(repo, "frontend");
      fs.mkdirSync(frontend, { recursive: true });
      expect(git(repo, "init", "-q").status).toBe(0);
      fs.writeFileSync(path.join(frontend, ".husky"), "not a folder\n");
      fs.writeFileSync(
        path.join(frontend, "package.json"),
        '{"name":"app","private":true}\n',
      );
      fs.symlinkSync(
        path.join(repoRoot, "node_modules"),
        path.join(frontend, "node_modules"),
      );

      const result = install(frontend);

      expect(result.status).not.toBe(0);
    },
    TIMEOUT,
  );
});
