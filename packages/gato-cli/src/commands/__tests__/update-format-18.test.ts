import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createProjectFromTag,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
} from "../../__tests__/helpers.js";
import { cloneSourceVersion } from "../../source/fetch.js";
import { spawnRunner } from "../../process/runner.js";
import { update } from "../update.js";

vi.setConfig({ testTimeout: 30_000 });

afterEach(async () => {
  await removeTempDirs();
});

async function setFormat(kitDir: string, gatoFormat: number): Promise<void> {
  const path = join(kitDir, "gato/gato.json");
  const json = JSON.parse(await readFile(path, "utf8")) as {
    gatoFormat: number;
  };
  json.gatoFormat = gatoFormat;
  await writeFile(path, `${JSON.stringify(json, null, 2)}\n`);
}

async function cloneTag(kitDir: string, version: string): Promise<string> {
  return cloneSourceVersion({
    source: kitDir,
    version,
    runner: spawnRunner,
    tmpDir: await makeTempDir("gato-tag-"),
    name: "kit",
  });
}

describe("update across the gatoFormat 18 bump", () => {
  it("a project on gatoFormat 17 updated to a format 18 source ends on 18", async () => {
    const kitDir = await makeTaggedKit(
      async (dir) => {
        await setFormat(dir, 18);
      },
      async (dir) => {
        await setFormat(dir, 17);
      },
    );
    const dir = await createProjectFromTag(kitDir, "app", []);

    const result = await update({
      projectDir: dir,
      version: "0.2.0",
      baseKitDir: await cloneTag(kitDir, "0.1.0"),
      targetKitDir: await cloneTag(kitDir, "0.2.0"),
      dryRun: false,
      install: false,
      runner: async () => {},
      log: () => {},
    });

    expect(result).toEqual({ exitCode: 0 });
    const state = JSON.parse(
      await readFile(join(dir, ".gato/state.json"), "utf8"),
    ) as { gatoFormat: number };
    expect(state.gatoFormat).toBe(18);
  });
});
