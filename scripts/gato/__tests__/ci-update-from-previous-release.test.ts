// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const workflowPath = path.join(repoRoot, ".github/workflows/gatojs.yml");
const ciDir = path.join(repoRoot, "scripts/gato/ci");
const scriptPath = path.join(ciDir, "update-previous-release.sh");
const libPath = path.join(ciDir, "lib.sh");

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
}

interface Job {
  name?: string;
  permissions?: unknown;
  steps?: Step[];
}

interface Workflow {
  jobs: Record<string, Job>;
}

const workflowText = readFileSync(workflowPath, "utf8");
const workflow = parse(workflowText) as Workflow;
const job: Job | undefined = workflow.jobs["update-from-previous-release"];

function readScript(): string {
  return readFileSync(scriptPath, "utf8");
}

function phasesRunBy(steps: Step[]): string[] {
  return steps.flatMap((entry) => {
    const match = /update-previous-release\.sh\s+(\S+)/.exec(entry.run ?? "");
    return match ? [match[1]] : [];
  });
}

describe("gatojs.yml published-CLI jobs are gone", () => {
  it("has no job named old-clis-stop", () => {
    expect(Object.keys(workflow.jobs)).not.toContain("old-clis-stop");
  });

  it("has no job named migrate-0-59", () => {
    expect(Object.keys(workflow.jobs)).not.toContain("migrate-0-59");
  });

  it("runs no step that calls old-clis.sh", () => {
    const commands = Object.values(workflow.jobs)
      .flatMap((entry) => entry.steps ?? [])
      .map((entry) => entry.run ?? "")
      .filter((command) => command.includes("old-clis.sh"));

    expect(commands).toEqual([]);
  });

  it("runs no step that calls migrate-0-59.sh", () => {
    const commands = Object.values(workflow.jobs)
      .flatMap((entry) => entry.steps ?? [])
      .map((entry) => entry.run ?? "")
      .filter((command) => command.includes("migrate-0-59.sh"));

    expect(commands).toEqual([]);
  });

  it("does not mention create-gato-app@", () => {
    expect(workflowText).not.toContain("create-gato-app@");
  });

  it("does not mention gato-cli@", () => {
    expect(workflowText).not.toContain("gato-cli@");
  });
});

describe("gatojs.yml update-from-previous-release job", () => {
  it("exists", () => {
    expect(job).toBeDefined();
  });

  it("is named Update from the previous release", () => {
    expect(job?.name).toBe("Update from the previous release");
  });

  it("checks out with fetch-depth 0", () => {
    const checkout = job?.steps?.find((entry) =>
      entry.uses?.startsWith("actions/checkout@"),
    );

    expect(checkout?.with?.["fetch-depth"]).toBe(0);
  });

  it("checks out without persisting credentials", () => {
    const checkout = job?.steps?.find((entry) =>
      entry.uses?.startsWith("actions/checkout@"),
    );

    expect(checkout?.with?.["persist-credentials"]).toBe(false);
  });

  it("runs the script phases prepare, update and verify in this order, once each", () => {
    expect(phasesRunBy(job?.steps ?? [])).toEqual([
      "prepare",
      "update",
      "verify",
    ]);
  });

  it("does not use GITHUB_TOKEN in any step", () => {
    expect(job).toBeDefined();
    expect(JSON.stringify(job ?? null)).not.toContain("GITHUB_TOKEN");
  });

  it("does not use secrets in any step", () => {
    expect(job).toBeDefined();
    expect(JSON.stringify(job ?? null)).not.toContain("secrets.");
  });

  it("requests no write permission", () => {
    expect(job).toBeDefined();
    expect(JSON.stringify(job?.permissions ?? {})).not.toContain("write");
  });
});

describe("scripts/gato/ci files", () => {
  it("has no old-clis.sh", () => {
    expect(existsSync(path.join(ciDir, "old-clis.sh"))).toBe(false);
  });

  it("has no migrate-0-59.sh", () => {
    expect(existsSync(path.join(ciDir, "migrate-0-59.sh"))).toBe(false);
  });

  it("has update-previous-release.sh", () => {
    expect(existsSync(scriptPath)).toBe(true);
  });

  it("has lib.sh", () => {
    expect(existsSync(libPath)).toBe(true);
  });
});

describe("update-previous-release.sh", () => {
  it("starts with the env bash shebang", () => {
    expect(readScript().startsWith("#!/usr/bin/env bash\n")).toBe(true);
  });

  it("sets strict shell options", () => {
    expect(readScript()).toContain("set -euo pipefail");
  });

  it("builds the previous source with git archive", () => {
    expect(readScript()).toContain("git archive");
  });

  it("picks the previous tag among tags merged into HEAD", () => {
    expect(readScript()).toContain("--merged HEAD");
  });

  it.each([
    "api.github.com",
    "GITHUB_TOKEN",
    "GH_TOKEN",
    "npx -y",
    "--kit-version",
    "curl",
  ])("does not contain %s", (forbidden) => {
    expect(readScript()).not.toContain(forbidden);
  });

  it("handles exactly the phases prepare, update and verify in its case", () => {
    const labels = [...readScript().matchAll(/^\s*([a-z][a-z-]*)\)/gm)].map(
      (match) => match[1],
    );

    expect(labels).toEqual(["prepare", "update", "verify"]);
  });

  it("lists prepare, update and verify in the usage message", () => {
    const usage = readScript()
      .split("\n")
      .filter((line) => /usage/i.test(line))
      .join("\n");

    expect(usage).toContain("prepare");
    expect(usage).toContain("update");
    expect(usage).toContain("verify");
  });
});

describe("update-previous-release.sh generation check", () => {
  function verifyFunctionText(): string {
    const match = /^verify\(\) \{\n[\s\S]*?\n\}\n/m.exec(readScript());
    return match ? match[0] : "";
  }

  it("checks the working tree with git status --porcelain and not git diff --exit-code", () => {
    const script = readScript();

    expect(script).toContain("git status --porcelain");
    expect(script).not.toContain("git diff --exit-code");
  });

  it("runs generate, then git status --porcelain, then doctor --files in verify", () => {
    const body = verifyFunctionText();
    const generate = body.indexOf("gato -- generate");
    const status = body.indexOf("git status --porcelain");
    const doctor = body.indexOf("doctor --files");

    expect(generate).toBeGreaterThanOrEqual(0);
    expect(status).toBeGreaterThan(generate);
    expect(doctor).toBeGreaterThan(status);
  });
});

describe("lib.sh", () => {
  const libText = existsSync(libPath) ? readFileSync(libPath, "utf8") : "";
  const functionNames = [
    ...libText.matchAll(/^([a-z_][a-z0-9_]*)\(\) \{/gm),
  ].map((match) => match[1]);

  it("defines the fail helper", () => {
    expect(functionNames).toContain("fail");
  });

  it("defines the next_version helper", () => {
    expect(functionNames).toContain("next_version");
  });

  it("has no function that the script does not call", () => {
    const script = readScript();
    const unused = functionNames.filter(
      (name) => !new RegExp(`\\b${name}\\b`).test(script),
    );

    expect(unused).toEqual([]);
  });
});

describe("update-previous-release.sh prepare with an existing next tag", () => {
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: "Tester",
    GIT_AUTHOR_EMAIL: "tester@example.com",
    GIT_COMMITTER_NAME: "Tester",
    GIT_COMMITTER_EMAIL: "tester@example.com",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
  };
  let sandbox = "";

  afterEach(() => {
    if (sandbox) {
      rmSync(sandbox, { recursive: true, force: true });
      sandbox = "";
    }
  });

  function git(cwd: string, ...args: string[]): string {
    return execFileSync("git", args, {
      cwd,
      env: gitEnv,
      encoding: "utf8",
    }).trim();
  }

  function writeFixtureFile(root: string, relative: string, content: string) {
    const target = path.join(root, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }

  function commitAll(workspace: string, message: string): string {
    git(workspace, "add", "-A");
    git(workspace, "commit", "-q", "--no-verify", "-m", message);
    return git(workspace, "rev-parse", "HEAD");
  }

  function createWorkspace(): { workspace: string; olderCommit: string } {
    sandbox = mkdtempSync(path.join(os.tmpdir(), "prev-release-"));
    const workspace = path.join(sandbox, "workspace");
    mkdirSync(workspace);
    git(workspace, "init", "-q", "-b", "main");
    writeFixtureFile(workspace, "gato/gato.json", '{"version":"0.115.0"}\n');
    writeFixtureFile(
      workspace,
      "gato/release/set-gato-version.mjs",
      [
        'import { writeFileSync } from "node:fs";',
        'writeFileSync("gato/gato.json", JSON.stringify({ version: process.argv[2] }) + "\\n");',
        "",
      ].join("\n"),
    );
    writeFixtureFile(
      workspace,
      ".gato/bin/gato.mjs",
      [
        'import { mkdirSync, writeFileSync } from "node:fs";',
        "mkdirSync(process.argv[3], { recursive: true });",
        'writeFileSync(process.argv[3] + "/project.txt", "project\\n");',
        "",
      ].join("\n"),
    );
    const olderCommit = commitAll(workspace, "chore(release): 0.115.0");
    git(workspace, "tag", "v0.115.0");
    git(workspace, "tag", "v0.116.0");
    writeFixtureFile(workspace, "feature.txt", "feature\n");
    commitAll(workspace, "feat: a branch change");
    return { workspace, olderCommit };
  }

  it("replaces the tag in the clone only and points it at the release commit", () => {
    const { workspace, olderCommit } = createWorkspace();
    const runnerTemp = path.join(sandbox, "runner");
    mkdirSync(runnerTemp);

    execFileSync("bash", [scriptPath, "prepare"], {
      cwd: workspace,
      env: {
        ...gitEnv,
        RUNNER_TEMP: runnerTemp,
        GITHUB_WORKSPACE: workspace,
      },
      encoding: "utf8",
      stdio: "pipe",
    });

    const source = path.join(runnerTemp, "source");
    expect(git(source, "rev-parse", "v0.116.0^{commit}")).toBe(
      git(source, "rev-parse", "HEAD"),
    );
    expect(git(source, "log", "-1", "--format=%s")).toBe(
      "chore(release): 0.116.0",
    );
    expect(git(workspace, "rev-parse", "v0.116.0^{commit}")).toBe(olderCommit);
  });
});

describe("update-previous-release.sh verify with an unpublished gato-cli", () => {
  const TIMEOUT = 60_000;
  const DEAD_REGISTRY = "http://127.0.0.1:9/";
  let sandbox = "";

  afterEach(() => {
    if (sandbox) {
      rmSync(sandbox, { recursive: true, force: true });
      sandbox = "";
    }
  });

  function environment(): NodeJS.ProcessEnv {
    const inherited = Object.entries(process.env).filter(
      ([name]) => !/^npm_/i.test(name),
    );
    return {
      ...Object.fromEntries(inherited),
      NODE_ENV: "test",
      GIT_AUTHOR_NAME: "Tester",
      GIT_AUTHOR_EMAIL: "tester@example.com",
      GIT_COMMITTER_NAME: "Tester",
      GIT_COMMITTER_EMAIL: "tester@example.com",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      GITHUB_WORKSPACE: path.join(sandbox, "workspace"),
      RUNNER_TEMP: path.join(sandbox, "runner"),
      CALLS_FILE: path.join(sandbox, "calls.txt"),
      npm_config_cache: path.join(sandbox, "npm-cache"),
      npm_config_registry: DEAD_REGISTRY,
      npm_config_fetch_retries: "0",
      npm_config_update_notifier: "false",
      npm_config_userconfig: path.join(sandbox, "npmrc"),
    };
  }

  function put(relative: string, content: string): void {
    const target = path.join(sandbox, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }

  function putJson(relative: string, value: unknown): void {
    put(relative, `${JSON.stringify(value, null, 2)}\n`);
  }

  function projectDir(): string {
    return path.join(sandbox, "runner/old");
  }

  function git(cwd: string, ...args: string[]): string {
    return execFileSync("git", args, {
      cwd,
      env: environment(),
      encoding: "utf8",
    }).trim();
  }

  function commitTree(dir: string): void {
    git(dir, "init", "-q");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "--no-verify", "-m", "fixture");
  }

  function createFixture(generateLine = ""): void {
    sandbox = realpathSync(
      mkdtempSync(path.join(os.tmpdir(), "prev-release-verify-")),
    );
    putJson("workspace/gato/gato.json", { version: "0.115.0" });
    putJson("runner/source/packages/gato-cli/package.json", {
      name: "gato-cli",
      version: "99.0.0",
      type: "module",
      bin: { gato: "dist/gato.mjs" },
      files: ["dist/gato.mjs"],
      scripts: {
        preinstall: "exit 1",
        install: "exit 1",
        postinstall: "exit 1",
        prepare: "exit 1",
        prepack: "exit 1",
      },
      devDependencies: { "@gatojs/eslint-config": "*", esbuild: "^0.28.2" },
    });
    put(
      "runner/source/.gato/bin/gato.mjs",
      '#!/usr/bin/env node\nconsole.log("99.0.0");\n',
    );
    commitTree(path.join(sandbox, "runner/source"));

    putJson("runner/old/package.json", {
      name: "old-project",
      version: "0.1.0",
      private: true,
      scripts: {
        gato: "node .gato/bin/gato.mjs",
        typecheck: "node .gato/bin/gato.mjs typecheck",
      },
      devDependencies: { "gato-cli": "^99.0.0" },
    });
    put("runner/old/.gitignore", "node_modules\n");
    put(
      "runner/old/.gato/bin/gato.mjs",
      [
        'import { execFileSync } from "node:child_process";',
        'import { appendFileSync, writeFileSync } from "node:fs";',
        'const dirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim();',
        'const call = process.argv.slice(2).join(" ");',
        "appendFileSync(process.env.CALLS_FILE, `${call} [${dirty}]\\n`);",
        generateLine,
        "",
      ].join("\n"),
    );
    commitTree(projectDir());
  }

  function runVerify(): { status: number | null; output: string } {
    const { status, stdout, stderr } = spawnSync(
      "bash",
      [scriptPath, "verify"],
      {
        cwd: path.join(sandbox, "workspace"),
        env: environment(),
        encoding: "utf8",
      },
    );
    return { status, output: `${stdout}${stderr}` };
  }

  function passVerify(): void {
    createFixture();
    const { status, output } = runVerify();
    expect(status, output).toBe(0);
  }

  function calls(): string {
    return readFileSync(path.join(sandbox, "calls.txt"), "utf8");
  }

  function readProjectJson(relative: string): unknown {
    return JSON.parse(readFileSync(path.join(projectDir(), relative), "utf8"));
  }

  it(
    "installs the CLI of the source without a registry and links a bin that prints 99.0.0",
    () => {
      passVerify();
      expect(
        execFileSync(path.join(projectDir(), "node_modules/.bin/gato"), [
          "--version",
        ]).toString(),
      ).toBe("99.0.0\n");
      expect(
        readProjectJson("node_modules/gato-cli/package.json"),
      ).toMatchObject({ name: "gato-cli", version: "99.0.0" });
    },
    TIMEOUT,
  );

  it(
    "points only the gato-cli devDependency at a file: package outside the project",
    () => {
      passVerify();
      const { devDependencies, ...rest } = readProjectJson("package.json") as {
        devDependencies: Record<string, string>;
      };
      expect(Object.keys(devDependencies)).toEqual(["gato-cli"]);
      expect(devDependencies["gato-cli"]).toMatch(/^file:/);
      const target = path.resolve(
        projectDir(),
        devDependencies["gato-cli"].slice("file:".length),
      );
      expect(existsSync(target)).toBe(true);
      expect(path.relative(projectDir(), target)).toMatch(/^\.\.\//);
      expect(rest).toEqual({
        name: "old-project",
        version: "0.1.0",
        private: true,
        scripts: {
          gato: "node .gato/bin/gato.mjs",
          typecheck: "node .gato/bin/gato.mjs typecheck",
        },
      });
    },
    TIMEOUT,
  );

  it(
    "runs generate, doctor --files and typecheck in this order on a clean committed tree",
    () => {
      passVerify();
      expect(calls()).toBe("generate []\ndoctor --files []\ntypecheck []\n");
      expect(git(projectDir(), "status", "--porcelain")).toBe("");
      expect(git(projectDir(), "log", "-1", "--format=%s")).toBe(
        "chore: install dependencies",
      );
    },
    TIMEOUT,
  );

  it(
    "still stops before doctor when generate changes the project",
    () => {
      createFixture(
        'if (call === "generate") writeFileSync("stray.txt", "x\\n");',
      );
      const { status, output } = runVerify();
      expect(status).toBe(1);
      expect(output).toContain("generate changed the project");
      expect(output).toContain("?? stray.txt");
      expect(calls()).toBe("generate []\n");
    },
    TIMEOUT,
  );

  it.each(["gato-cli@", "npm view", "registry.npmjs.org"])(
    "does not contain %s",
    (forbidden) => {
      expect(readScript()).not.toContain(forbidden);
    },
  );
});
