// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { huskyInvocation, ownGitHooks } from "../install-git-hooks.mjs";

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

describe("scripts/install-git-hooks.mjs in a subfolder with core.hooksPath in the global git config", () => {
  function makeRepository(hooksPath: string) {
    const repo = path.join(root, "repo");
    const frontend = path.join(repo, "frontend");
    const globalConfig = path.join(root, "global.gitconfig");
    fs.mkdirSync(frontend, { recursive: true });
    fs.writeFileSync(globalConfig, `[core]\n\thooksPath = ${hooksPath}\n`);
    expect(git(repo, "init", "-q").status).toBe(0);
    makeProject(frontend);
    return { repo, frontend, env: { GIT_CONFIG_GLOBAL: globalConfig } };
  }

  function expectGlobalInCharge(
    result: ReturnType<typeof install>,
    repo: string,
    message: string,
  ) {
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(message);
    const local = git(repo, "config", "--local", "core.hooksPath");
    expect(local.status).toBe(1);
    expect(local.stdout).toBe("");
    expect(fs.existsSync(path.join(repo, "frontend/.husky/_"))).toBe(false);
  }

  it.each([
    [
      "/x/hooks",
      'core.hooksPath is set to "/x/hooks" outside this repository; git hooks of GatoJS are not installed.\n',
    ],
    [
      "frontend/.husky/_",
      'core.hooksPath is set to "frontend/.husky/_" outside this repository; git hooks of GatoJS are not installed.\n',
    ],
    [
      "",
      'core.hooksPath is set to "" outside this repository; git hooks of GatoJS are not installed.\n',
    ],
  ])(
    "leaves the global value %j in charge",
    (hooksPath, message) => {
      const { repo, frontend, env } = makeRepository(hooksPath);

      expectGlobalInCharge(install(frontend, env), repo, message);
    },
    TIMEOUT,
  );

  it(
    "leaves a value from the system git config in charge",
    () => {
      const { repo, frontend, env } = makeRepository("/x/hooks");

      expectGlobalInCharge(
        install(frontend, {
          GIT_CONFIG_SYSTEM: env.GIT_CONFIG_GLOBAL,
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_NOSYSTEM: "0",
        }),
        repo,
        'core.hooksPath is set to "/x/hooks" outside this repository; git hooks of GatoJS are not installed.\n',
      );
    },
    TIMEOUT,
  );

  it(
    "names the global value, not the repository's own hooks, when both exist",
    () => {
      const { repo, frontend, env } = makeRepository("/x/hooks");
      fs.mkdirSync(path.join(repo, ".git/hooks"), { recursive: true });
      fs.writeFileSync(path.join(repo, ".git/hooks/pre-commit"), "#!/bin/sh\n");

      expectGlobalInCharge(
        install(frontend, env),
        repo,
        'core.hooksPath is set to "/x/hooks" outside this repository; git hooks of GatoJS are not installed.\n',
      );
    },
    TIMEOUT,
  );

  it(
    "installs as usual when the repository itself already has frontend/.husky/_",
    () => {
      const { repo, frontend, env } = makeRepository("/x/hooks");
      expect(
        git(repo, "config", "core.hooksPath", "frontend/.husky/_").status,
      ).toBe(0);

      const result = install(frontend, env);

      expect(result.status).toBe(0);
      expect(result.stdout).not.toContain("outside this repository");
      expect(fs.existsSync(path.join(frontend, ".husky/_/pre-commit"))).toBe(
        true,
      );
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

describe("ownGitHooks", () => {
  it.each([
    [[], false],
    [["pre-commit.sample"], false],
    [["pre-commit.sample", "commit-msg.sample"], false],
    [["pre-commit"], true],
    [["commit-msg.sample", "pre-push"], true],
    [["pre-commit.sample.old"], true],
    [["sample"], true],
  ])("%j gives %s", (names, expected) => {
    expect(ownGitHooks(names)).toBe(expected);
  });
});

describe("scripts/install-git-hooks.mjs in a repository with its own hooks", () => {
  const OWN_HOOKS =
    /^The repository has its own git hooks in (.+); git hooks of GatoJS are not installed\. Remove them and run npm run prepare to install the GatoJS hooks\.\n$/;

  function makeRepository(name: string) {
    const repo = path.join(root, name);
    fs.mkdirSync(repo);
    expect(git(repo, "init", "-q").status).toBe(0);
    fs.rmSync(path.join(repo, ".git/hooks"), { recursive: true, force: true });
    return repo;
  }

  function writeHook(repo: string, name: string) {
    fs.mkdirSync(path.join(repo, ".git/hooks"), { recursive: true });
    fs.writeFileSync(path.join(repo, ".git/hooks", name), "#!/bin/sh\n", {
      mode: 0o755,
    });
  }

  function makeFrontend(repo: string) {
    const frontend = path.join(repo, "frontend");
    fs.mkdirSync(frontend);
    makeProject(frontend);
    return frontend;
  }

  function expectHooksLeftAlone(
    result: ReturnType<typeof install>,
    project: string,
    hooksFolder: string,
  ) {
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(OWN_HOOKS);
    const named = OWN_HOOKS.exec(result.stdout)?.[1] ?? "";
    expect(fs.realpathSync(path.resolve(project, named))).toBe(hooksFolder);
    const hooksPath = git(project, "config", "core.hooksPath");
    expect(hooksPath.status).toBe(1);
    expect(hooksPath.stdout).toBe("");
    expect(fs.existsSync(path.join(project, ".husky/_"))).toBe(false);
  }

  it(
    "leaves them alone for a project in frontend/ and names their folder",
    () => {
      const repo = makeRepository("repo");
      writeHook(repo, "pre-commit.sample");
      writeHook(repo, "pre-commit");
      const frontend = makeFrontend(repo);

      expectHooksLeftAlone(
        install(frontend),
        frontend,
        path.join(repo, ".git/hooks"),
      );
    },
    TIMEOUT,
  );

  it.each([
    ["only *.sample files", ["pre-commit.sample", "pre-push.sample"], true],
    ["an empty folder", [], true],
    ["no folder", [], false],
  ])(
    "installs as usual for a project in frontend/ with %s",
    (_label, names, withFolder) => {
      const repo = makeRepository("repo");
      if (withFolder) {
        fs.mkdirSync(path.join(repo, ".git/hooks"));
      }
      names.forEach((name) => writeHook(repo, name));
      const frontend = makeFrontend(repo);

      const result = install(frontend);

      expect(result.status).toBe(0);
      expect(result.stdout).not.toContain("own git hooks");
      expect(git(repo, "config", "core.hooksPath").stdout).toBe(
        "frontend/.husky/_\n",
      );
    },
    TIMEOUT,
  );

  it(
    "installs as usual for a project at the root of the repository",
    () => {
      const repo = makeRepository("repo");
      writeHook(repo, "pre-commit");
      makeProject(repo);

      const result = install(repo);

      expect(result.status).toBe(0);
      expect(result.stdout).not.toContain("own git hooks");
      expect(git(repo, "config", "core.hooksPath").stdout).toBe(".husky/_\n");
    },
    TIMEOUT,
  );

  it(
    "installs as usual when core.hooksPath is already frontend/.husky/_",
    () => {
      const repo = makeRepository("repo");
      writeHook(repo, "pre-commit");
      expect(
        git(repo, "config", "core.hooksPath", "frontend/.husky/_").status,
      ).toBe(0);
      const frontend = makeFrontend(repo);

      const result = install(frontend);

      expect(result.status).toBe(0);
      expect(result.stdout).not.toContain("own git hooks");
      expect(git(repo, "config", "core.hooksPath").stdout).toBe(
        "frontend/.husky/_\n",
      );
      expect(fs.existsSync(path.join(frontend, ".husky/_/pre-commit"))).toBe(
        true,
      );
    },
    TIMEOUT,
  );

  it(
    "names another core.hooksPath, not the hooks folder, when both exist",
    () => {
      const repo = makeRepository("repo");
      writeHook(repo, "pre-commit");
      expect(git(repo, "config", "core.hooksPath", ".githooks").status).toBe(0);
      const frontend = makeFrontend(repo);

      const result = install(frontend);

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        'core.hooksPath is already set to ".githooks"; git hooks are not installed. Unset it (git config --unset core.hooksPath) to let GatoJS install them.\n',
      );
      expect(git(repo, "config", "core.hooksPath").stdout).toBe(".githooks\n");
    },
    TIMEOUT,
  );

  it(
    "exits non-zero and sets nothing when the hooks folder is a regular file",
    () => {
      const repo = makeRepository("repo");
      fs.writeFileSync(path.join(repo, ".git/hooks"), "not a folder\n");
      const frontend = makeFrontend(repo);

      const result = install(frontend);

      expect(result.status).not.toBe(0);
      const hooksPath = git(repo, "config", "core.hooksPath");
      expect(hooksPath.status).toBe(1);
      expect(hooksPath.stdout).toBe("");
    },
    TIMEOUT,
  );

  it(
    "leaves the hooks of the main checkout alone in a linked worktree",
    () => {
      const repo = makeRepository("repo");
      const commit = git(
        repo,
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.com",
        "commit",
        "-q",
        "--allow-empty",
        "-m",
        "first",
      );
      expect(commit.status).toBe(0);
      const worktree = path.join(root, "worktree");
      expect(git(repo, "worktree", "add", "-q", worktree).status).toBe(0);
      writeHook(repo, "pre-commit");
      const frontend = makeFrontend(worktree);

      expectHooksLeftAlone(
        install(frontend),
        frontend,
        path.join(repo, ".git/hooks"),
      );
    },
    TIMEOUT,
  );
});
