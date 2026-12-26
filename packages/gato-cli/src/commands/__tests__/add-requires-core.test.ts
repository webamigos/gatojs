import { readFile, writeFile } from "node:fs/promises";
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

async function projectWithCore(version: string): Promise<string> {
  const dir = await createProject("my-app", []);
  const state = await readState(dir);
  state.modules.core = { ...state.modules.core, version };
  await writeState(dir, state);
  return dir;
}

function addDemo(projectDir: string, module = "demo") {
  return add({
    projectDir,
    modules: [module],
    kitDir,
    install: false,
    runner,
    log,
  });
}

describe("add: requiresCore", () => {
  it("refuses a module whose core range is not satisfied and writes nothing", async () => {
    await setRequiresCore("demo", ">=0.61.0");
    const dir = await projectWithCore("0.60.8");
    const before = await snapshotDir(dir, IGNORE);
    await expect(addDemo(dir)).rejects.toThrow(
      "module demo requires core >=0.61.0, installed 0.60.8",
    );
    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
    expect(Object.keys((await readState(dir)).modules)).toEqual(["core"]);
    expect(runner).not.toHaveBeenCalled();
  });

  it("accepts a core exactly at the lower bound of the range", async () => {
    await setRequiresCore("demo", ">=0.61.0");
    const dir = await projectWithCore("0.61.0");
    expect(await addDemo(dir)).toEqual({ added: ["demo"] });
  });

  it("accepts a core above the lower bound of the range", async () => {
    await setRequiresCore("demo", ">=0.61.0");
    const dir = await projectWithCore("0.62.3");
    expect(await addDemo(dir)).toEqual({ added: ["demo"] });
  });

  it("refuses a core just below the lower bound", async () => {
    await setRequiresCore("demo", ">=0.61.0");
    const dir = await projectWithCore("0.60.99");
    await expect(addDemo(dir)).rejects.toThrow(
      "module demo requires core >=0.61.0, installed 0.60.99",
    );
  });

  it("accepts a module without requiresCore for any core version", async () => {
    const dir = await projectWithCore("0.0.1");
    expect(await addDemo(dir)).toEqual({ added: ["demo"] });
  });

  it("names the dependency when a required module has an unsatisfied range", async () => {
    await setRequiresCore("demo", ">=0.61.0");
    const dir = await projectWithCore("0.60.8");
    const before = await snapshotDir(dir, IGNORE);
    await expect(addDemo(dir, "needs-demo")).rejects.toThrow(
      "module demo requires core >=0.61.0, installed 0.60.8",
    );
    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
  });
});
