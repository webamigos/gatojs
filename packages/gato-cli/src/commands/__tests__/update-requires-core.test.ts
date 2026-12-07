import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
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
import { readState } from "../../manifest/state.js";
import { spawnRunner } from "../../process/runner.js";
import type { Runner } from "../../process/runner.js";
import { update } from "../update.js";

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

describe("update: requiresCore", () => {
  it("refuses a module version that requires a newer core and writes nothing", async () => {
    const setup = await prepare(async (kitDir) => {
      await editModule(kitDir, "demo", (json) => {
        json.version = "0.4.0";
        json.requiresCore = ">=9.0.0";
      });
    });
    const before = await snapshotDir(setup.dir, IGNORE);
    await expect(run(setup)).rejects.toThrow(
      "module demo requires core >=9.0.0, installed 0.2.0",
    );
    expect(await snapshotDir(setup.dir, IGNORE)).toEqual(before);
    expect((await readState(setup.dir)).modules.demo?.version).toBe("0.3.0");
  });

  it("accepts the update when core is updated to a satisfying version in the same run", async () => {
    const setup = await prepare(async (kitDir) => {
      await editModule(kitDir, "core", (json) => {
        json.version = "9.0.0";
      });
      await editModule(kitDir, "demo", (json) => {
        json.version = "0.4.0";
        json.requiresCore = ">=9.0.0";
      });
    });
    await run(setup);
    const state = await readState(setup.dir);
    expect(state.modules.core?.version).toBe("9.0.0");
    expect(state.modules.demo?.version).toBe("0.4.0");
  });

  it("accepts a range whose lower bound equals the installed core", async () => {
    const setup = await prepare(async (kitDir) => {
      await editModule(kitDir, "demo", (json) => {
        json.version = "0.4.0";
        json.requiresCore = ">=0.2.0";
      });
    });
    await run(setup);
    expect((await readState(setup.dir)).modules.demo?.version).toBe("0.4.0");
  });

  it("accepts an update of a module without requiresCore", async () => {
    const setup = await prepare(async (kitDir) => {
      await editModule(kitDir, "demo", (json) => {
        json.version = "0.4.0";
      });
    });
    await run(setup);
    expect((await readState(setup.dir)).modules.demo?.version).toBe("0.4.0");
  });
});
