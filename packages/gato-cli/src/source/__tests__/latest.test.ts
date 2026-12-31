import { execFile } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { latestStableVersion, readLatestVersion } from "../latest.js";

// WHY: tests build git repositories through several subprocesses; on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 30_000 });

const exec = promisify(execFile);

afterEach(async () => {
  vi.unstubAllEnvs();
  await removeTempDirs();
});

async function git(dir: string, ...args: string[]): Promise<void> {
  await exec("git", ["-C", dir, ...args]);
}

async function makeRepo(tags: string[]): Promise<string> {
  const dir = await makeTempDir("gato-latest-");
  await git(dir, "init", "-q");
  await git(dir, "config", "user.name", "Test");
  await git(dir, "config", "user.email", "test@example.com");
  await git(dir, "commit", "-q", "--no-verify", "--allow-empty", "-m", "first");
  for (const tag of tags) {
    await git(dir, "tag", tag);
  }
  return dir;
}

async function rejectionOf(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    return error as Error;
  }
  throw new Error("the promise did not reject");
}

describe("latestStableVersion", () => {
  it.each([
    ["minor", ["v0.9.0", "v0.10.0", "v0.2.0"], "0.10.0"],
    ["major", ["v9.0.0", "v10.0.0", "v2.0.0"], "10.0.0"],
    ["patch", ["v0.1.9", "v0.1.10", "v0.1.2"], "0.1.10"],
  ])("compares the %s part as a number", (_part, tags, expected) => {
    expect(latestStableVersion(tags)).toBe(expected);
  });

  it("skips a newer release candidate", () => {
    expect(latestStableVersion(["v0.10.0", "v1.0.0-rc.1"])).toBe("0.10.0");
  });

  it.each([
    "gato-cli@2.0.0",
    "create-gato-app@3.0.0",
    "3.0.0",
    "19.0.0",
    "v4",
    "v5.0",
    "v6.0.0.0",
    "xv7.0.0",
    "release/v8.0.0",
  ])("does not count the tag %s", (tag) => {
    expect(latestStableVersion(["v0.10.0", tag])).toBe("0.10.0");
    expect(latestStableVersion([tag])).toBeNull();
  });

  it.each([[[]], [["v1.0.0-rc.1"]]])(
    "returns null when %j has no stable version",
    (tags) => {
      expect(latestStableVersion(tags)).toBeNull();
    },
  );

  test.prop([
    fc.shuffledSubarray(
      [
        "v0.9.0",
        "v0.10.0",
        "v0.2.0",
        "v0.9.12",
        "v1.0.0-rc.1",
        "gato-cli@2.0.0",
        "3.0.0",
      ],
      { minLength: 7 },
    ),
  ])("gives the same version for every order of the tags", (tags) => {
    expect(latestStableVersion(tags)).toBe("0.10.0");
  });

  test.prop([fc.stringMatching(/^[0-9A-Za-z]+(\.[0-9A-Za-z]+)*$/)])(
    "never picks a version with a prerelease part",
    (prerelease) => {
      expect(latestStableVersion(["v0.10.0", `v9.9.9-${prerelease}`])).toBe(
        "0.10.0",
      );
    },
  );
});

describe("readLatestVersion", () => {
  it("reads lightweight and annotated tags from a local path and a file address", async () => {
    const source = await makeRepo(["v0.1.0", "v0.2.0"]);
    await git(source, "tag", "-a", "v0.3.0", "-m", "0.3.0");
    expect(await readLatestVersion(source)).toBe("0.3.0");
    expect(await readLatestVersion(pathToFileURL(source).href)).toBe("0.3.0");
  });

  it("ignores branches, nested tags and package tags with a higher version", async () => {
    const source = await makeRepo([
      "v0.1.0",
      "old/v8.0.0",
      "gato-cli@9.0.0",
      "v1.0.0-rc.1",
    ]);
    await git(source, "branch", "v7.0.0");
    expect(await readLatestVersion(source)).toBe("0.1.0");
  });

  it.each([
    ["no tags", []],
    ["only a release candidate and a package tag", ["v1.0.0-rc.1", "a@2.0.0"]],
  ])("fails for a source with %s", async (_name, tags) => {
    const source = await makeRepo(tags);
    const error = await rejectionOf(readLatestVersion(source));
    expect(error.message).toBe(`No stable GatoJS version found in ${source}`);
  });

  it("fails with the original error as cause when git cannot read the source", async () => {
    const source = join(await makeTempDir("gato-latest-"), "missing");
    const error = await rejectionOf(readLatestVersion(source));
    expect(error.message).toBe(
      `Could not read GatoJS versions from ${source}. Check access (gh auth status) or pass --source <path>`,
    );
    expect(error.cause).toBeInstanceOf(Error);
    expect((error.cause as Error).message).toContain("ls-remote");
  });

  it("treats a source that looks like a git option as an address", async () => {
    const current = await makeRepo(["v0.1.0"]);
    await git(current, "remote", "add", "origin", current);
    vi.stubEnv("GIT_DIR", join(current, ".git"));
    const error = await rejectionOf(readLatestVersion("--get-url"));
    expect(error.message).toBe(
      "Could not read GatoJS versions from --get-url. Check access (gh auth status) or pass --source <path>",
    );
  });
});
