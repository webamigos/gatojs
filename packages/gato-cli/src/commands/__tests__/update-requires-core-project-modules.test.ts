import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createProjectFromTag,
  IGNORE,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import { cloneSourceVersion } from "../../source/fetch.js";
import { readState, writeState } from "../../manifest/state.js";
import { spawnRunner } from "../../process/runner.js";
import type { Runner } from "../../process/runner.js";
import { update } from "../update.js";

const exec = promisify(execFile);

vi.setConfig({ testTimeout: 30_000 });

const runner = vi.fn<Runner>(async () => {});
let log: ReturnType<typeof vi.fn<(line: string) => void>>;

beforeEach(() => {
  log = vi.fn<(line: string) => void>();
  runner.mockReset();
  runner.mockImplementation(async () => {});
});

afterEach(async () => {
  await removeTempDirs();
});

async function editModule(
  kitDir: string,
  module: string,
  edit: (json: Record<string, unknown>) => void,
): Promise<void> {
  const path = join(kitDir, "gato", "modules", `${module}.json`);
  const json = JSON.parse(await readFile(path, "utf8")) as Record<
    string,
    unknown
  >;
  edit(json);
  await writeFile(path, `${JSON.stringify(json, null, 2)}\n`);
}

async function prepare(kit: (kitDir: string) => Promise<void>) {
  const kitDir = await makeTaggedKit(kit);
  const dir = await createProjectFromTag(kitDir, "app", ["demo"]);
  const clone = async (version: string) =>
    cloneSourceVersion({
      source: kitDir,
      version,
      runner: spawnRunner,
      tmpDir: await makeTempDir("wa-kit-tag-"),
      name: "kit",
    });
  return {
    dir,
    baseKitDir: await clone("0.1.0"),
    targetKitDir: await clone("0.2.0"),
  };
}

function run(setup: Awaited<ReturnType<typeof prepare>>) {
  return update({
    projectDir: setup.dir,
    version: "0.2.0",
    baseKitDir: setup.baseKitDir,
    targetKitDir: setup.targetKitDir,
    dryRun: false,
    install: false,
    runner,
    log,
  });
}

function projectManifest(requiresCore?: string) {
  return {
    name: "crm",
    version: "0.1.0",
    description: "crm",
    requires: [],
    files: ["src/features/crm/**"],
    dependencies: {},
    devDependencies: {},
    env: [],
    schemaRelations: [],
    compose: null,
    selfhostCompose: null,
    ciSteps: null,
    workspaces: [],
    scripts: {},
    verify: null,
    ...(requiresCore === undefined ? {} : { requiresCore }),
  };
}

async function withProjectModule(requiresCore?: string) {
  const setup = await prepare(async (kitDir) => {
    await editModule(kitDir, "core", (json) => {
      json.version = "0.61.0";
    });
  });
  const state = await readState(setup.dir);
  state.projectModules.crm = { manifest: projectManifest(requiresCore) };
  await writeState(setup.dir, state);
  await exec("git", ["-C", setup.dir, "add", "-A"]);
  await exec("git", [
    "-C",
    setup.dir,
    "commit",
    "-q",
    "--no-verify",
    "-m",
    "add crm",
  ]);
  return setup;
}

describe("update: requiresCore of project modules", () => {
  it("refuses a project module that requires a newer core and writes nothing", async () => {
    const setup = await withProjectModule(">=0.62.0");
    const before = await snapshotDir(setup.dir, IGNORE);
    await expect(run(setup)).rejects.toThrow(
      "module crm requires core >=0.62.0, installed 0.61.0",
    );
    expect(await snapshotDir(setup.dir, IGNORE)).toEqual(before);
  });

  it("accepts a project module whose range the target core satisfies", async () => {
    const setup = await withProjectModule(">=0.60.0");
    await run(setup);
    expect((await readState(setup.dir)).modules.core?.version).toBe("0.61.0");
  });

  it("accepts a project module without requiresCore", async () => {
    const setup = await withProjectModule();
    await run(setup);
    expect((await readState(setup.dir)).modules.core?.version).toBe("0.61.0");
  });
});
