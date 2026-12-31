import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GLOBAL_HOOKS_CONFIG,
  isolateGitConfig,
} from "../../__tests__/git-config.js";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { execGit, type GitRunner } from "../git.js";
import { gitHooksLines, gitHooksState } from "../git-hooks.js";

const NOT_INSTALLED =
  "Git hooks are not installed in the repository: run npm run prepare in frontend/.";
const SET_OUTSIDE =
  'Git hooks of frontend/ do not run: core.hooksPath is set to "/home/me/hooks" outside this repository.';
const SET_IN_REPOSITORY =
  'Git hooks of frontend/ do not run: core.hooksPath of the repository is ".husky/_". One repository runs the git hooks of one project.';

beforeEach(() => isolateGitConfig());

afterEach(async () => {
  vi.unstubAllEnvs();
  await removeTempDirs();
});

async function repository(localHooksPath: string | null): Promise<string> {
  const root = await makeTempDir("gato-git-hooks-");
  expect((await execGit(["init", "-q"], root)).exitCode).toBe(0);
  if (localHooksPath !== null) {
    const { exitCode } = await execGit(
      ["config", "--local", "core.hooksPath", localHooksPath],
      root,
    );
    expect(exitCode).toBe(0);
  }
  return root;
}

function stateOf(root: string, runGit: GitRunner = execGit) {
  return gitHooksState({ root, repositoryPath: "frontend", runGit });
}

async function linesOf(root: string): Promise<string[]> {
  return gitHooksLines(await stateOf(root), "frontend");
}

describe("git hooks of a project in frontend without a global core.hooksPath", () => {
  it("are installed when the repository points to frontend/.husky/_", async () => {
    const root = await repository("frontend/.husky/_");
    expect(await stateOf(root)).toEqual({ kind: "installed" });
    expect(await linesOf(root)).toEqual([]);
  });

  it("are unset when no core.hooksPath is configured", async () => {
    const root = await repository(null);
    expect(await stateOf(root)).toEqual({ kind: "unset" });
    expect(await linesOf(root)).toEqual([NOT_INSTALLED]);
  });

  it("do not run when the repository points to another folder", async () => {
    const root = await repository(".husky/_");
    expect(await stateOf(root)).toEqual({
      kind: "other",
      hooksPath: ".husky/_",
    });
    expect(await linesOf(root)).toEqual([SET_IN_REPOSITORY]);
  });

  it("keep the prepare advice when the repository has its own hook in .git/hooks", async () => {
    const root = await repository(null);
    await mkdir(join(root, ".git/hooks"), { recursive: true });
    await writeFile(join(root, ".git/hooks/pre-commit"), "#!/bin/sh\n");
    expect(await linesOf(root)).toEqual([NOT_INSTALLED]);
  });
});

describe("git hooks of a project in frontend with a global core.hooksPath", () => {
  beforeEach(() => isolateGitConfig(GLOBAL_HOOKS_CONFIG));

  it("do not run and the path is reported as set outside the repository", async () => {
    const root = await repository(null);
    expect(await stateOf(root)).toEqual({
      kind: "outside",
      hooksPath: "/home/me/hooks",
    });
    expect(await linesOf(root)).toEqual([SET_OUTSIDE]);
  });

  it("are installed when the repository points to frontend/.husky/_", async () => {
    const root = await repository("frontend/.husky/_");
    expect(await stateOf(root)).toEqual({ kind: "installed" });
    expect(await linesOf(root)).toEqual([]);
  });

  it("are reported with the path of the repository when both are set", async () => {
    const root = await repository(".husky/_");
    expect(await stateOf(root)).toEqual({
      kind: "other",
      hooksPath: ".husky/_",
    });
    expect(await linesOf(root)).toEqual([SET_IN_REPOSITORY]);
  });
});

describe("git hooks when git config fails", () => {
  it("are unset when git is missing", async () => {
    expect(
      await stateOf("/repository", async () => ({ exitCode: 127, stdout: "" })),
    ).toEqual({ kind: "unset" });
  });

  it("ignore the output of a failed git config", async () => {
    expect(
      await stateOf("/repository", async () => ({
        exitCode: 1,
        stdout: "/home/me/hooks\n",
      })),
    ).toEqual({ kind: "unset" });
  });
});
