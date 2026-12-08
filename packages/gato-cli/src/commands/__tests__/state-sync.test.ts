import { existsSync } from "node:fs";
import { cp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import { stateSync } from "../state-sync.js";

const fixturesDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../__tests__/fixtures",
);

let dir: string;

async function copyFixture(name: string): Promise<string> {
  const target = join(await makeTempDir("gato-state-sync-"), name);
  await cp(join(fixturesDir, name), target, { recursive: true });
  return target;
}

async function stubModuleFiles(): Promise<string[]> {
  return (await readdir(join(dir, "kit/modules"))).sort();
}

afterEach(async () => {
  await removeTempDirs();
});

describe("stateSync on a gato/ checkout", () => {
  beforeEach(async () => {
    dir = await copyFixture("gato-source");
    await rm(join(dir, "kit"), { recursive: true });
  });

  it("creates no kit/ directory and no .wa/bin/wa.mjs", async () => {
    await stateSync(dir);
    expect(existsSync(join(dir, "kit"))).toBe(false);
    expect(existsSync(join(dir, ".wa/bin/wa.mjs"))).toBe(false);
  });

  it("writes the project state from the real manifests", async () => {
    await stateSync(dir);
    const state = JSON.parse(
      await readFile(join(dir, ".gato/state.json"), "utf8"),
    ) as { modules: Record<string, { manifest: { files: string[] } }> };
    expect(state.modules["audit-logs"]?.manifest.files).toEqual([
      "src/features/audit-logs/**",
    ]);
  });

  it("reports changed true on the first run and false on the second", async () => {
    expect(await stateSync(dir)).toEqual({ changed: true });
    expect(await stateSync(dir)).toEqual({ changed: false });
  });

  it("leaves every file byte for byte the same on the second run", async () => {
    await stateSync(dir);
    const first = await snapshotDir(dir, []);
    await stateSync(dir);
    expect(await snapshotDir(dir, [])).toEqual(first);
  });

  it("fails on a manifest whose name differs from its file name and writes no kit/", async () => {
    const path = join(dir, "gato/modules/audit-logs.json");
    const manifest = JSON.parse(await readFile(path, "utf8"));
    await writeFile(path, JSON.stringify({ ...manifest, name: "other" }));
    await expect(stateSync(dir)).rejects.toHaveProperty(
      "message",
      'gato/modules/audit-logs.json: name "other" does not match the file name',
    );
    expect(existsSync(join(dir, "kit"))).toBe(false);
  });

  it("does not recreate kit/ when a gato/ checkout is synced twice", async () => {
    await stateSync(dir);
    await stateSync(dir);
    expect(existsSync(join(dir, "kit"))).toBe(false);
  });
});

describe("stateSync on a kit/ checkout", () => {
  beforeEach(async () => {
    dir = await copyFixture("kit-legacy");
  });

  it("leaves the real kit/kit.json and kit/modules/*.json byte for byte the same", async () => {
    const before = await snapshotDir(join(dir, "kit"), []);
    await stateSync(dir);
    expect(await snapshotDir(join(dir, "kit"), [])).toEqual(before);
  });

  it("adds no file to kit/modules", async () => {
    await stateSync(dir);
    expect(await stubModuleFiles()).toEqual([
      "core.json",
      "demo.json",
      "needs-demo.json",
    ]);
  });
});

describe("stateSync on a directory that is not a GatoJS checkout", () => {
  it("fails with the not-a-checkout message and writes nothing", async () => {
    dir = await makeTempDir("gato-state-sync-empty-");
    await expect(stateSync(dir)).rejects.toHaveProperty(
      "message",
      `No gato/gato.json in ${dir}; this is not a GatoJS checkout`,
    );
    expect(await readdir(dir)).toEqual([]);
  });
});
