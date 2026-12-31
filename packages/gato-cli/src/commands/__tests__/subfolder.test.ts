import { existsSync } from "node:fs";
import {
  cp,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GLOBAL_HOOKS_CONFIG,
  isolateGitConfig,
} from "../../__tests__/git-config.js";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { execGit } from "../../process/git.js";
import { doctorFiles } from "../doctor.js";
import { subfolder } from "../subfolder.js";

const MINIMAL_PROJECT = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../generate/__tests__/fixtures/minimal",
);

const CI_SOURCE =
  "on:\n  push:\n    branches: [main]\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm ci\n";

const RECORDED_FRONTEND =
  'Recorded repositoryPath "frontend" in .gato/state.json.';
const AT_THE_ROOT =
  "The project is at the root of its git repository; nothing to do.";
const SESSION_LINE =
  "A session started in the repository root reads only ../.claude/settings.json. Add these hooks to it:";
const HOOKS_NOT_INSTALLED =
  "Git hooks are not installed in the repository: run npm run prepare in frontend/.";
const HOOKS_SET_OUTSIDE =
  'Git hooks of frontend/ do not run: core.hooksPath is set to "/home/me/hooks" outside this repository.';
const HOOKS_SET_IN_REPOSITORY =
  'Git hooks of frontend/ do not run: core.hooksPath of the repository is ".husky/_". One repository runs the git hooks of one project.';

function settingsBlock(repositoryPath: string): string {
  return JSON.stringify(
    {
      hooks: {
        SessionStart: [
          {
            hooks: [
              {
                type: "command",
                command: `cd "$CLAUDE_PROJECT_DIR/${repositoryPath}" && node .gato/bin/gato.mjs skills link`,
              },
            ],
          },
        ],
        PreToolUse: [
          {
            matcher: "Edit|Write",
            hooks: [
              {
                type: "command",
                command: `node "$CLAUDE_PROJECT_DIR/${repositoryPath}/.claude/hooks/block-comments.mjs"`,
              },
              {
                type: "command",
                command: `node "$CLAUDE_PROJECT_DIR/${repositoryPath}/.claude/hooks/protect-tests.mjs"`,
              },
              {
                type: "command",
                command: `node "$CLAUDE_PROJECT_DIR/${repositoryPath}/.claude/hooks/protect-gato-files.mjs"`,
              },
            ],
          },
        ],
      },
    },
    null,
    2,
  );
}

async function put(dir: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

function text(dir: string, path: string): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

async function git(args: string[], cwd: string): Promise<void> {
  const outcome = await execGit(args, cwd);
  expect(outcome.exitCode, args.join(" ")).toBe(0);
}

async function projectIn(
  repositoryPath: string,
  withGit = true,
): Promise<{ repo: string; project: string }> {
  const repo = await makeTempDir("gato-subfolder-command-");
  const project = repositoryPath === "" ? repo : join(repo, repositoryPath);
  await cp(MINIMAL_PROJECT, project, { recursive: true });
  await put(project, ".github/workflows/ci.yml", CI_SOURCE);
  if (withGit) {
    await git(["init", "-q"], repo);
  }
  return { repo, project };
}

async function setState(
  project: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const state = JSON.parse(await text(project, ".gato/state.json")) as object;
  await put(
    project,
    ".gato/state.json",
    JSON.stringify({ ...state, ...patch }, null, 2),
  );
}

async function repositoryPathOf(project: string): Promise<unknown> {
  const state = JSON.parse(await text(project, ".gato/state.json")) as Record<
    string,
    unknown
  >;
  return state.repositoryPath;
}

async function run(
  projectDir: string,
): Promise<{ code: number; lines: string[]; output: string }> {
  const lines: string[] = [];
  const code = await subfolder({
    projectDir,
    log: (line) => lines.push(line),
    runGit: execGit,
  });
  return { code, lines, output: lines.join("\n") };
}

beforeEach(() => isolateGitConfig());

afterEach(async () => {
  vi.unstubAllEnvs();
  await removeTempDirs();
});

describe("subfolder in frontend/ of a repository", () => {
  it("exits 0 and records repositoryPath frontend", async () => {
    const { project } = await projectIn("frontend");
    const { code } = await run(project);
    expect(code).toBe(0);
    expect(await repositoryPathOf(project)).toBe("frontend");
  });

  it("prints the recorded line once, before the settings block", async () => {
    const { project } = await projectIn("frontend");
    const { lines } = await run(project);
    expect(lines.filter((line) => line === RECORDED_FRONTEND)).toHaveLength(1);
    expect(lines.indexOf(RECORDED_FRONTEND)).toBeLessThan(
      lines.indexOf(SESSION_LINE),
    );
  });

  it("writes the root workflows and lists each one", async () => {
    const { repo, project } = await projectIn("frontend");
    await put(project, ".github/workflows/e2e.yml", CI_SOURCE);
    const { lines } = await run(project);
    expect(lines).toContain("Wrote ../.github/workflows/gato-ci.yml");
    expect(lines).toContain("Wrote ../.github/workflows/gato-e2e.yml");
    expect((await readdir(join(repo, ".github/workflows"))).sort()).toEqual([
      "gato-ci.yml",
      "gato-e2e.yml",
    ]);
    expect(
      (await text(repo, ".github/workflows/gato-ci.yml")).split("\n")[0],
    ).toBe(
      "# generated by GatoJS from frontend/.github/workflows/ci.yml: edit that file and run npx gato generate",
    );
  });

  it("prints the settings block for the repository root after the Wrote lines", async () => {
    const { project } = await projectIn("frontend");
    const { output } = await run(project);
    expect(output).toContain(`${SESSION_LINE}\n${settingsBlock("frontend")}`);
    expect(
      output.indexOf("Wrote ../.github/workflows/gato-ci.yml"),
    ).toBeLessThan(output.indexOf(SESSION_LINE));
  });

  it("names every hook command of the block with the project folder", async () => {
    const { project } = await projectIn("frontend");
    const { output } = await run(project);
    expect(output).toContain(
      'cd \\"$CLAUDE_PROJECT_DIR/frontend\\" && node .gato/bin/gato.mjs skills link',
    );
    for (const hook of [
      "block-comments",
      "protect-tests",
      "protect-gato-files",
    ]) {
      expect(output).toContain(
        `node \\"$CLAUDE_PROJECT_DIR/frontend/.claude/hooks/${hook}.mjs\\"`,
      );
    }
  });

  it("ends with the git hooks line when core.hooksPath is not set", async () => {
    const { project } = await projectIn("frontend");
    const { output } = await run(project);
    expect(output.split("\n").at(-1)).toBe(HOOKS_NOT_INSTALLED);
  });

  it("ends with the path of the repository when core.hooksPath points elsewhere", async () => {
    const { repo, project } = await projectIn("frontend");
    await git(["config", "--local", "core.hooksPath", ".husky/_"], repo);
    const { code, output } = await run(project);
    expect(code).toBe(0);
    expect(output.split("\n").at(-1)).toBe(HOOKS_SET_IN_REPOSITORY);
    expect(output).not.toContain("npm run prepare");
  });

  it("prints no git hooks line when core.hooksPath is frontend/.husky/_", async () => {
    const { repo, project } = await projectIn("frontend");
    await git(
      ["config", "--local", "core.hooksPath", "frontend/.husky/_"],
      repo,
    );
    const { code, output } = await run(project);
    expect(code).toBe(0);
    expect(output).not.toContain("Git hooks are not installed");
    expect(output.endsWith(settingsBlock("frontend"))).toBe(true);
  });

  it("keeps a second run free of byte changes in the root workflows", async () => {
    const { repo, project } = await projectIn("frontend");
    await run(project);
    const first = await text(repo, ".github/workflows/gato-ci.yml");
    const second = await run(project);
    expect(second.code).toBe(0);
    expect(await text(repo, ".github/workflows/gato-ci.yml")).toBe(first);
    expect(await repositoryPathOf(project)).toBe("frontend");
  });
});

describe("subfolder with a global core.hooksPath", () => {
  beforeEach(() => isolateGitConfig(GLOBAL_HOOKS_CONFIG));

  it("ends with the path set outside the repository and no advice to run prepare", async () => {
    const { project } = await projectIn("frontend");
    const { code, output } = await run(project);
    expect(code).toBe(0);
    expect(output.split("\n").at(-1)).toBe(HOOKS_SET_OUTSIDE);
    expect(output).not.toContain("npm run prepare");
  });

  it("prints no git hooks line when the repository points to frontend/.husky/_", async () => {
    const { repo, project } = await projectIn("frontend");
    await git(
      ["config", "--local", "core.hooksPath", "frontend/.husky/_"],
      repo,
    );
    const { output } = await run(project);
    expect(output).not.toContain("Git hooks");
    expect(output.endsWith(settingsBlock("frontend"))).toBe(true);
  });

  it("names the path of the repository when both are set", async () => {
    const { repo, project } = await projectIn("frontend");
    await git(["config", "--local", "core.hooksPath", ".husky/_"], repo);
    const { output } = await run(project);
    expect(output.split("\n").at(-1)).toBe(HOOKS_SET_IN_REPOSITORY);
    expect(output).not.toContain("/home/me/hooks");
  });
});

describe("subfolder and doctor on the same repository", () => {
  it.each([
    ["no core.hooksPath", "", null, HOOKS_NOT_INSTALLED],
    ["a global core.hooksPath", GLOBAL_HOOKS_CONFIG, null, HOOKS_SET_OUTSIDE],
    [
      "a core.hooksPath of the repository",
      "",
      ".husky/_",
      HOOKS_SET_IN_REPOSITORY,
    ],
  ])(
    "print the same git hooks line for %s",
    async (_name, globalConfig, localHooksPath, expected) => {
      await isolateGitConfig(globalConfig);
      const { repo, project } = await projectIn("frontend");
      if (localHooksPath !== null) {
        await git(
          ["config", "--local", "core.hooksPath", localHooksPath],
          repo,
        );
      }
      const { lines } = await run(project);
      const doctorLines: string[] = [];
      const { exitCode } = await doctorFiles({
        projectDir: project,
        cli: "npx gato",
        log: (line) => doctorLines.push(line),
        env: {},
        runGit: execGit,
      });
      const aboutHooks = (line: string) => line.startsWith("Git hooks");
      expect(lines.filter(aboutHooks)).toEqual([expected]);
      expect(doctorLines.filter(aboutHooks)).toEqual([expected]);
      expect(exitCode).toBe(0);
    },
  );
});

describe("subfolder in apps/web/ of a repository", () => {
  it("records apps/web and names the root two levels up", async () => {
    const { repo, project } = await projectIn("apps/web");
    const { code, lines, output } = await run(project);
    expect(code).toBe(0);
    expect(await repositoryPathOf(project)).toBe("apps/web");
    expect(lines).toContain(
      'Recorded repositoryPath "apps/web" in .gato/state.json.',
    );
    expect(lines).toContain("Wrote ../../.github/workflows/gato-ci.yml");
    expect(existsSync(join(repo, ".github/workflows/gato-ci.yml"))).toBe(true);
    expect(output).toContain(
      `A session started in the repository root reads only ../../.claude/settings.json. Add these hooks to it:\n${settingsBlock("apps/web")}`,
    );
    expect(output.split("\n").at(-1)).toBe(
      "Git hooks are not installed in the repository: run npm run prepare in apps/web/.",
    );
  });
});

describe("subfolder at the root of a repository", () => {
  it("prints only the nothing-to-do line and leaves the state", async () => {
    const { project } = await projectIn("");
    const before = await text(project, ".gato/state.json");
    const { code, lines } = await run(project);
    expect(code).toBe(0);
    expect(lines).toEqual([AT_THE_ROOT]);
    expect(await text(project, ".gato/state.json")).toBe(before);
  });

  it("writes no workflow anywhere", async () => {
    const { project } = await projectIn("");
    await run(project);
    expect(await readdir(join(project, ".github/workflows"))).toEqual([
      "ci.yml",
    ]);
  });

  it("removes a recorded repositoryPath and says so", async () => {
    const { project } = await projectIn("");
    await setState(project, { repositoryPath: "frontend" });
    const { code, lines } = await run(project);
    expect(code).toBe(0);
    expect(lines).toEqual([
      'Removed repositoryPath "frontend" from .gato/state.json: the project is at the root of its git repository.',
    ]);
    const state = JSON.parse(await text(project, ".gato/state.json")) as object;
    expect(Object.keys(state)).not.toContain("repositoryPath");
  });
});

describe("subfolder outside a git repository", () => {
  it("fails and changes neither the state nor the folders around it", async () => {
    const { repo, project } = await projectIn("frontend", false);
    const before = await text(project, ".gato/state.json");
    const lines: string[] = [];
    const code = await subfolder({
      projectDir: project,
      log: (line) => lines.push(line),
      runGit: execGit,
    }).catch(() => 1);
    expect(code).toBe(1);
    expect(await text(project, ".gato/state.json")).toBe(before);
    expect(existsSync(join(repo, ".github"))).toBe(false);
    expect(lines.join("\n")).not.toContain("Recorded repositoryPath");
  });

  it("names the folder and git init when git cannot place the project", async () => {
    const { project } = await projectIn("frontend", false);
    let message = "";
    const lines: string[] = [];
    const code = await subfolder({
      projectDir: project,
      log: (line) => lines.push(line),
      runGit: async () => ({ exitCode: 128, stdout: "" }),
    }).catch((error: unknown) => {
      message = error instanceof Error ? error.message : String(error);
      return 1;
    });
    expect(code).toBe(1);
    expect([message, ...lines]).toContain(
      `No git repository around ${project}. Run git init in the repository root first.`,
    );
  });
});

describe("subfolder with a project workflow that is not valid YAML", () => {
  it("fails with the file name and leaves the state", async () => {
    const { repo, project } = await projectIn("frontend");
    await put(project, ".github/workflows/ci.yml", "on: [push\n");
    const before = await text(project, ".gato/state.json");
    let message = "";
    const lines: string[] = [];
    const code = await subfolder({
      projectDir: project,
      log: (line) => lines.push(line),
      runGit: execGit,
    }).catch((error: unknown) => {
      message = error instanceof Error ? error.message : String(error);
      return 1;
    });
    expect(code).toBe(1);
    expect(
      [message, ...lines].some((line) =>
        line.startsWith(
          "frontend/.github/workflows/ci.yml is not valid YAML: ",
        ),
      ),
    ).toBe(true);
    expect(await text(project, ".gato/state.json")).toBe(before);
    expect(existsSync(join(repo, ".github"))).toBe(false);
  });
});

const FRONTEND_CI_COPY =
  "# generated by GatoJS from frontend/.github/workflows/ci.yml: edit that file and run npx gato generate\nname: ci\n";
const FRONTEND_E2E_COPY =
  "# generated by GatoJS from frontend/.github/workflows/e2e.yml: edit that file and run npx gato generate\nname: e2e\n";

describe("subfolder after the project moved", () => {
  it("records the new folder, rewrites its own copy and removes the stale one", async () => {
    const { repo, project } = await projectIn("app");
    await setState(project, { repositoryPath: "frontend" });
    await put(repo, ".github/workflows/gato-ci.yml", FRONTEND_CI_COPY);
    await put(repo, ".github/workflows/gato-e2e.yml", FRONTEND_E2E_COPY);
    await put(repo, ".github/workflows/backend.yml", "name: backend\n");
    const { code, lines } = await run(project);
    expect(code).toBe(0);
    expect(await repositoryPathOf(project)).toBe("app");
    expect(lines).toContain("Wrote ../.github/workflows/gato-ci.yml");
    expect(lines).toContain("Removed ../.github/workflows/gato-e2e.yml");
    expect((await readdir(join(repo, ".github/workflows"))).sort()).toEqual([
      "backend.yml",
      "gato-ci.yml",
    ]);
    expect(
      (await text(repo, ".github/workflows/gato-ci.yml")).split("\n")[0],
    ).toBe(
      "# generated by GatoJS from app/.github/workflows/ci.yml: edit that file and run npx gato generate",
    );
    expect(await text(repo, ".github/workflows/backend.yml")).toBe(
      "name: backend\n",
    );
  });

  it("leaves the copy of another project in the repository", async () => {
    const { repo, project } = await projectIn("app");
    await setState(project, { repositoryPath: "frontend" });
    const other =
      "# generated by GatoJS from admin/.github/workflows/e2e.yml: edit that file and run npx gato generate\nname: e2e\n";
    await put(repo, ".github/workflows/gato-e2e.yml", other);
    await run(project);
    expect(await text(repo, ".github/workflows/gato-e2e.yml")).toBe(other);
  });

  it("removes the old copies inside a project moved to the root of its repository", async () => {
    const { project } = await projectIn("");
    await setState(project, { repositoryPath: "frontend" });
    await put(project, ".github/workflows/gato-ci.yml", FRONTEND_CI_COPY);
    await put(project, ".github/workflows/gato-e2e.yml", FRONTEND_E2E_COPY);
    await put(project, ".github/workflows/gato-own.yml", "name: own\n");
    const { code, lines } = await run(project);
    expect(code).toBe(0);
    expect([...lines].sort()).toEqual([
      "Removed .github/workflows/gato-ci.yml",
      "Removed .github/workflows/gato-e2e.yml",
      'Removed repositoryPath "frontend" from .gato/state.json: the project is at the root of its git repository.',
    ]);
    expect((await readdir(join(project, ".github/workflows"))).sort()).toEqual([
      "ci.yml",
      "gato-own.yml",
    ]);
  });
});

describe("subfolder next to a root gato-ci.yml of the repository", () => {
  it("skips the file it did not write and says so", async () => {
    const { repo, project } = await projectIn("frontend");
    await put(repo, ".github/workflows/gato-ci.yml", "name: ours\n");
    const { code, lines } = await run(project);
    expect(code).toBe(0);
    expect(lines).toContain(
      "Skipped ../.github/workflows/gato-ci.yml: not written by GatoJS",
    );
    expect(await text(repo, ".github/workflows/gato-ci.yml")).toBe(
      "name: ours\n",
    );
  });
});

const WEB_CI_HEADER =
  "# generated by GatoJS from web/.github/workflows/ci.yml: edit that file and run npx gato generate";
const WEB_E2E_HEADER =
  "# generated by GatoJS from web/.github/workflows/e2e.yml: edit that file and run npx gato generate";

async function movedFromFrontendToWeb(): Promise<{
  repo: string;
  project: string;
}> {
  const { repo, project: frontend } = await projectIn("frontend");
  await put(frontend, ".github/workflows/e2e.yml", CI_SOURCE);
  await run(frontend);
  const project = join(repo, "web");
  await rename(frontend, project);
  return { repo, project };
}

async function headersOf(repo: string): Promise<(string | undefined)[]> {
  const ci = await text(repo, ".github/workflows/gato-ci.yml");
  const e2e = await text(repo, ".github/workflows/gato-e2e.yml");
  return [ci.split("\n")[0], e2e.split("\n")[0]];
}

describe("subfolder that failed after the project moved from frontend to web", () => {
  it.each([["gato-ci.yml"], ["gato-e2e.yml"]])(
    "keeps the recorded folder when the path of %s is a folder and repeats cleanly",
    async (name) => {
      const { repo, project } = await movedFromFrontendToWeb();
      const copy = join(repo, ".github/workflows", name);
      await rm(copy);
      await mkdir(copy);
      await expect(run(project)).rejects.toThrow(/EISDIR/);
      expect(await repositoryPathOf(project)).toBe("frontend");
      await rm(copy, { recursive: true });
      expect((await run(project)).code).toBe(0);
      expect(await headersOf(repo)).toEqual([WEB_CI_HEADER, WEB_E2E_HEADER]);
      expect(await repositoryPathOf(project)).toBe("web");
    },
  );

  it.each([["gato-ci.yml"], ["gato-e2e.yml"]])(
    "keeps the recorded folder when writing %s fails and repeats cleanly",
    async (name) => {
      const { repo, project } = await movedFromFrontendToWeb();
      const copy = join(repo, ".github/workflows", name);
      await rm(copy);
      await symlink(join(repo, "missing-folder/copy.yml"), copy);
      await expect(run(project)).rejects.toThrow(/ENOENT/);
      expect(await repositoryPathOf(project)).toBe("frontend");
      await rm(copy);
      const { code, output } = await run(project);
      expect(code).toBe(0);
      expect(output).not.toContain("Skipped");
      expect(await headersOf(repo)).toEqual([WEB_CI_HEADER, WEB_E2E_HEADER]);
      expect(await repositoryPathOf(project)).toBe("web");
    },
  );

  it("records no folder when the first run cannot write a copy", async () => {
    const { repo, project } = await projectIn("frontend");
    await mkdir(join(repo, ".github/workflows"), { recursive: true });
    await symlink(
      join(repo, "missing-folder/copy.yml"),
      join(repo, ".github/workflows/gato-ci.yml"),
    );
    await expect(run(project)).rejects.toThrow(/ENOENT/);
    expect(await repositoryPathOf(project)).toBeUndefined();
  });

  it("keeps the recorded folder of a project moved to the root when its old copies cannot be removed", async () => {
    const { project } = await projectIn("");
    await setState(project, { repositoryPath: "frontend" });
    await put(project, ".github/workflows/gato-ci.yml", FRONTEND_CI_COPY);
    const obstacle = join(project, ".github/workflows/gato-e2e.yml");
    await mkdir(obstacle);
    await expect(run(project)).rejects.toThrow(/EISDIR/);
    expect(await repositoryPathOf(project)).toBe("frontend");
    await rm(obstacle, { recursive: true });
    expect((await run(project)).code).toBe(0);
    expect(await readdir(join(project, ".github/workflows"))).toEqual([
      "ci.yml",
    ]);
    expect(await repositoryPathOf(project)).toBeUndefined();
  });
});
