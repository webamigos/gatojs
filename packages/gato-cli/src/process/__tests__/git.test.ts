import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { execGit, repositoryLocation, type GitRunner } from "../git.js";

afterEach(async () => {
  vi.unstubAllEnvs();
  await removeTempDirs();
});

async function gitRepository(): Promise<string> {
  const repo = await makeTempDir("gato-git-");
  const init = await execGit(["init", "-q"], repo);
  expect(init.exitCode).toBe(0);
  return repo;
}

describe("execGit", () => {
  it("resolves with the output of a successful command", async () => {
    const repo = await gitRepository();
    const outcome = await execGit(["rev-parse", "--is-inside-work-tree"], repo);
    expect(outcome).toEqual({ exitCode: 0, stdout: "true\n" });
  });

  it("resolves with a non-zero exit code instead of throwing", async () => {
    const dir = await makeTempDir("gato-git-outside-");
    const outcome = await execGit(["rev-parse", "--show-toplevel"], dir);
    expect(outcome.exitCode).toBe(128);
  });

  it("resolves with exit code 127 when git cannot be found", async () => {
    const dir = await makeTempDir("gato-git-missing-");
    vi.stubEnv("PATH", join(dir, "no-binaries-here"));
    const outcome = await execGit(["--version"], dir);
    expect(outcome).toEqual({ exitCode: 127, stdout: "" });
  });
});

describe("repositoryLocation", () => {
  it("names the root and the prefix of a project in a subfolder", async () => {
    const repo = await gitRepository();
    await mkdir(join(repo, "frontend"));
    expect(await repositoryLocation(join(repo, "frontend"), execGit)).toEqual({
      root: await realpath(repo),
      prefix: "frontend",
    });
  });

  it("gives a deeper prefix without a trailing slash", async () => {
    const repo = await gitRepository();
    await mkdir(join(repo, "apps/web"), { recursive: true });
    expect(
      (await repositoryLocation(join(repo, "apps/web"), execGit))?.prefix,
    ).toBe("apps/web");
  });

  it("gives an empty prefix at the root of the repository", async () => {
    const repo = await gitRepository();
    expect(await repositoryLocation(repo, execGit)).toEqual({
      root: await realpath(repo),
      prefix: "",
    });
  });

  it("is null outside a git repository", async () => {
    const dir = await makeTempDir("gato-git-outside-");
    expect(await repositoryLocation(dir, execGit)).toBeNull();
  });

  it("is null when git fails", async () => {
    const failing: GitRunner = async () => ({ exitCode: 128, stdout: "" });
    expect(await repositoryLocation("/anywhere", failing)).toBeNull();
  });

  it("is null when git fails even with output", async () => {
    const failing: GitRunner = async () => ({
      exitCode: 128,
      stdout: "/r\nfrontend/\n",
    });
    expect(await repositoryLocation("/anywhere", failing)).toBeNull();
  });

  it("is null when git is missing", async () => {
    const missing: GitRunner = async () => ({ exitCode: 127, stdout: "" });
    expect(await repositoryLocation("/anywhere", missing)).toBeNull();
  });
});
