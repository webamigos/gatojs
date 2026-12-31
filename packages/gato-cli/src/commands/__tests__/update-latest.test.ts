import { execFile } from "node:child_process";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  commitAll,
  createProjectFromTag,
  IGNORE,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import type { UpdateArgs } from "../../args.js";
import { spawnRunner } from "../../process/runner.js";
import type { Runner } from "../../process/runner.js";
import { cloneSourceVersion } from "../../source/fetch.js";
import { updateFromSource } from "../update.js";

// WHY: tests spawn git or build projects through subprocesses; on a loaded runner that passes the default 5 s,
// so this file raises its own limit instead of the global one.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const exec = promisify(execFile);

const AUTH_MODULE = "src/features/auth/module.ts";
const UPDATED_AUTH = 'export default { key: "auth", version: "v0.2.0" };\n';
const FIRST_LINE = "Latest GatoJS version: 0.2.0 (the project is on 0.1.0)";
const DIRTY_TREE =
  "Uncommitted changes in the project; commit or stash them before updating";

let kitDir: string;
let dir: string;
let tmpRoot: string;
let runner: ReturnType<typeof vi.fn<Runner>>;
let lines: string[];

beforeEach(async () => {
  kitDir = await makeTaggedKit(async (kit) => {
    await writeFile(join(kit, AUTH_MODULE), UPDATED_AUTH);
  });
  dir = await createProjectFromTag(kitDir, "app", []);
  tmpRoot = await makeTempDir("gato-latest-root-");
  lines = [];
  runner = vi.fn<Runner>(async (command, args, cwd) => {
    if (command === "git") {
      await spawnRunner(command, args, cwd);
    }
  });
});

afterEach(async () => {
  await removeTempDirs();
});

function run(
  overrides: Partial<UpdateArgs> = {},
  options: { bundleKitDir?: string; envSource?: string } = {},
) {
  return updateFromSource({
    projectDir: dir,
    args: {
      version: "latest",
      kit: kitDir,
      fromKit: null,
      dryRun: false,
      install: true,
      ...overrides,
    },
    envSource: options.envSource,
    bundleKitDir: options.bundleKitDir ?? dir,
    runner,
    log: (line) => {
      lines.push(line);
    },
    tmpRoot,
  });
}

function callsOf(command: string) {
  return runner.mock.calls.filter(([name]) => name === command);
}

async function tagSource(source: string, tag: string): Promise<void> {
  await exec("git", ["-C", source, "tag", tag]);
}

async function makeOtherSource(): Promise<string> {
  const source = await makeTempDir("gato-latest-other-");
  await exec("git", ["-C", source, "init", "-q"]);
  await exec("git", ["-C", source, "config", "user.name", "Test"]);
  await exec("git", ["-C", source, "config", "user.email", "test@example.com"]);
  await writeFile(join(source, "README.md"), "other\n");
  await commitAll(source, "other");
  await tagSource(source, "v9.0.0");
  return source;
}

async function changeState(changes: Record<string, string>): Promise<void> {
  const path = join(dir, ".gato", "state.json");
  const state = JSON.parse(await readFile(path, "utf8")) as object;
  await writeFile(
    path,
    `${JSON.stringify({ ...state, ...changes }, null, 2)}\n`,
  );
  await commitAll(dir, "state");
}

async function cloneTarget(): Promise<string> {
  return cloneSourceVersion({
    source: kitDir,
    version: "0.2.0",
    runner: spawnRunner,
    tmpDir: await makeTempDir("gato-latest-tag-"),
    name: "kit",
  });
}

function expectHandover(source: string, flags: string[] = []): void {
  const clones = callsOf("git");
  expect(clones).toHaveLength(1);
  const cloneArgs = clones[0]?.[1] ?? [];
  expect(cloneArgs.slice(3, 8)).toEqual([
    "--branch",
    "v0.2.0",
    "--quiet",
    "--",
    source,
  ]);
  const target = cloneArgs[8] as string;
  expect(callsOf("node")).toEqual([
    [
      "node",
      [
        join(target, ".gato/bin/gato.mjs"),
        "update",
        "0.2.0",
        "--from-source",
        target,
        "--source",
        source,
        ...flags,
      ],
      dir,
    ],
  ]);
}

describe("updateFromSource with latest: a newer version exists", () => {
  it("prints the version and hands the exact version to the CLI of the target", async () => {
    expect(await run()).toEqual({ exitCode: 0 });
    expect(lines).toEqual([FIRST_LINE]);
    expectHandover(kitDir);
    expect(await readdir(tmpRoot)).toEqual([]);
  });

  it("prints the version before the first clone", async () => {
    let linesAtClone: string[] | null = null;
    runner.mockImplementation(async (command, args, cwd) => {
      linesAtClone ??= [...lines];
      if (command === "git") {
        await spawnRunner(command, args, cwd);
      }
    });
    await run();
    expect(linesAtClone).toEqual([FIRST_LINE]);
  });

  it("skips a newer release candidate and a package tag", async () => {
    await tagSource(kitDir, "v0.3.0-rc.1");
    await tagSource(kitDir, "gato-cli@5.0.0");
    expect(await run()).toEqual({ exitCode: 0 });
    expect(lines).toEqual([FIRST_LINE]);
    expectHandover(kitDir);
  });

  it("updates the files when the running CLI belongs to the newest version", async () => {
    const bundleKitDir = await cloneTarget();
    expect(await run({ install: false }, { bundleKitDir })).toEqual({
      exitCode: 0,
    });
    expect(lines[0]).toBe(FIRST_LINE);
    expect(callsOf("node")).toEqual([]);
    expect(await readFile(join(dir, AUTH_MODULE), "utf8")).toBe(UPDATED_AUTH);
    const state = JSON.parse(
      await readFile(join(dir, ".gato", "state.json"), "utf8"),
    ) as { gatoVersion: string };
    expect(state.gatoVersion).toBe("0.2.0");
  });

  it("moves a project on a release candidate to its stable version", async () => {
    await changeState({ gatoVersion: "0.2.0-rc.1" });
    expect(await run()).toEqual({ exitCode: 0 });
    expect(lines).toEqual([
      "Latest GatoJS version: 0.2.0 (the project is on 0.2.0-rc.1)",
    ]);
    expectHandover(kitDir);
  });

  it("stops on uncommitted changes without a clone", async () => {
    await writeFile(join(dir, "notes.txt"), "draft\n");
    await expect(run()).rejects.toThrow(DIRTY_TREE);
    expect(runner).not.toHaveBeenCalled();
    expect(await readdir(tmpRoot)).toEqual([]);
  });
});

describe("updateFromSource with latest and --dry-run", () => {
  it("passes the exact version and the flags to the CLI of the target", async () => {
    const before = await snapshotDir(dir, IGNORE);
    expect(await run({ dryRun: true, install: false })).toEqual({
      exitCode: 0,
    });
    expect(lines).toEqual([FIRST_LINE]);
    expectHandover(kitDir, ["--dry-run", "--no-install"]);
    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
  });

  it("changes no file when the running CLI belongs to the newest version", async () => {
    const bundleKitDir = await cloneTarget();
    const before = await snapshotDir(dir, IGNORE);
    expect(await run({ dryRun: true }, { bundleKitDir })).toEqual({
      exitCode: 0,
    });
    expect(lines[0]).toBe(FIRST_LINE);
    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
  });
});

describe("updateFromSource with latest: nothing to update", () => {
  let onlyFirst: string;

  beforeEach(async () => {
    onlyFirst = await makeTempDir("gato-latest-first-");
    await exec("git", ["clone", "-q", kitDir, onlyFirst]);
    await exec("git", ["-C", onlyFirst, "tag", "-d", "v0.2.0"]);
  });

  it("only says that the project is already on the newest version", async () => {
    expect(await run({ kit: onlyFirst })).toEqual({ exitCode: 0 });
    expect(lines).toEqual(["Project is already on GatoJS 0.1.0"]);
    expect(runner).not.toHaveBeenCalled();
  });

  it("says the same with uncommitted changes in the project", async () => {
    await writeFile(join(dir, "notes.txt"), "draft\n");
    expect(await run({ kit: onlyFirst })).toEqual({ exitCode: 0 });
    expect(lines).toEqual(["Project is already on GatoJS 0.1.0"]);
    expect(runner).not.toHaveBeenCalled();
  });

  it("leaves a project newer than the newest stable version alone", async () => {
    await changeState({ gatoVersion: "0.3.0-rc.1" });
    const before = await snapshotDir(dir, IGNORE);
    expect(await run()).toEqual({ exitCode: 0 });
    expect(lines).toEqual([
      "Project has GatoJS 0.3.0-rc.1, newer than the latest stable version 0.2.0: nothing to update",
    ]);
    expect(runner).not.toHaveBeenCalled();
    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
  });
});

describe("updateFromSource with an explicit version", () => {
  it("still refuses an older version", async () => {
    await changeState({ gatoVersion: "0.2.0" });
    await expect(run({ version: "0.1.0" })).rejects.toThrow(
      "Project has GatoJS 0.2.0, newer than 0.1.0; update does not downgrade",
    );
    expect(runner).not.toHaveBeenCalled();
  });

  it("does not print the latest version", async () => {
    expect(await run({ version: "0.2.0" })).toEqual({ exitCode: 0 });
    expect(lines).toEqual([]);
    expectHandover(kitDir);
  });
});

describe("updateFromSource with latest: the source", () => {
  it("--source wins over GATO_SOURCE and the state file", async () => {
    const other = await makeOtherSource();
    await changeState({ gatoRepo: other });
    await run({ kit: kitDir }, { envSource: other });
    expect(lines).toEqual([FIRST_LINE]);
    expectHandover(kitDir);
  });

  it("GATO_SOURCE wins over the state file", async () => {
    await changeState({ gatoRepo: await makeOtherSource() });
    await run({ kit: null }, { envSource: kitDir });
    expect(lines).toEqual([FIRST_LINE]);
    expectHandover(kitDir);
  });

  it("the state file is used last, with a path relative to the project", async () => {
    await changeState({ gatoRepo: relative(dir, kitDir) });
    await run({ kit: null });
    expect(lines).toEqual([FIRST_LINE]);
    expectHandover(kitDir);
  });

  it("refuses a source that looks like an option", async () => {
    await expect(run({ kit: "--upload-pack=x" })).rejects.toThrow(
      "Invalid GatoJS source: --upload-pack=x",
    );
    expect(runner).not.toHaveBeenCalled();
  });

  it("stops without changes when the source cannot be read", async () => {
    const missing = join(tmpRoot, "missing");
    const before = await snapshotDir(dir, IGNORE);
    await expect(run({ kit: missing })).rejects.toThrow(
      `Could not read GatoJS versions from ${missing}. Check access (gh auth status) or pass --source <path>`,
    );
    expect(runner).not.toHaveBeenCalled();
    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
    expect(await readdir(tmpRoot)).toEqual([]);
  });
});
