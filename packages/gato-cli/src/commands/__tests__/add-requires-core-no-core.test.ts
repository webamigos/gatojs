import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createProject,
  IGNORE,
  makeKitRepo,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import { readState, writeState } from "../../manifest/state.js";
import type { Runner } from "../../process/runner.js";
import { add } from "../add.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let kitDir: string;
let runner: ReturnType<typeof vi.fn<Runner>>;
let log: ReturnType<typeof vi.fn<(line: string) => void>>;

beforeEach(async () => {
  kitDir = await makeKitRepo("source");
  runner = vi.fn<Runner>(async () => {});
  log = vi.fn<(line: string) => void>();
});

afterEach(async () => {
  await removeTempDirs();
});

async function setRequiresCore(module: string, range: string): Promise<void> {
  const path = join(kitDir, "gato", "modules", `${module}.json`);
  const json = JSON.parse(await readFile(path, "utf8")) as Record<
    string,
    unknown
  >;
  json.requiresCore = range;
  await writeFile(path, `${JSON.stringify(json, null, 2)}\n`);
}

async function projectWithoutCore(): Promise<string> {
  const dir = await createProject("my-app", []);
  const state = await readState(dir);
  const coreFiles = Object.keys(state.modules.core?.files ?? {});
  delete (state.modules as Record<string, unknown>).core;
  await writeState(dir, state);
  await Promise.all(
    coreFiles.map((file) => rm(join(dir, file), { force: true })),
  );
  return dir;
}

function addDemo(projectDir: string) {
  return add({
    projectDir,
    modules: ["demo"],
    kitDir,
    install: false,
    runner,
    log,
  });
}

describe("add: requiresCore in a project state without a core entry", () => {
  it("uses the core version being added and accepts a satisfied range", async () => {
    await setRequiresCore("demo", ">=0.1.0");
    const dir = await projectWithoutCore();
    const result = await addDemo(dir);
    expect([...result.added].sort()).toEqual(["core", "demo"]);
    expect(Object.keys((await readState(dir)).modules).sort()).toEqual([
      "core",
      "demo",
    ]);
  });

  it("refuses an unsatisfied range against the core version being added and writes nothing", async () => {
    await setRequiresCore("demo", ">=0.3.0");
    const dir = await projectWithoutCore();
    const before = await snapshotDir(dir, IGNORE);
    await expect(addDemo(dir)).rejects.toThrow(
      "module demo requires core >=0.3.0, installed 0.2.0",
    );
    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
    expect(runner).not.toHaveBeenCalled();
  });

  it("does not fail with a TypeError when the module has no requiresCore", async () => {
    const dir = await projectWithoutCore();
    const result = await addDemo(dir);
    expect([...result.added].sort()).toEqual(["core", "demo"]);
  });
});
