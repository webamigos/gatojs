import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readServerRegistry } from "../../__tests__/auth-plugins-kit.js";
import {
  createProjectFromTag,
  IGNORE,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
  snapshotDir,
  writeKitModule,
} from "../../__tests__/helpers.js";
import { spawnRunner } from "../../process/runner.js";
import { cloneSourceVersion } from "../../source/fetch.js";
import { update } from "../update.js";

vi.setConfig({ testTimeout: 30_000 });

afterEach(async () => {
  await removeTempDirs();
});

async function setGatoFormat(kitDir: string, format: number): Promise<void> {
  const path = join(kitDir, "gato/gato.json");
  const json = JSON.parse(await readFile(path, "utf8")) as Record<
    string,
    unknown
  >;
  json.gatoFormat = format;
  await writeFile(path, `${JSON.stringify(json, null, 2)}\n`);
}

async function writeMcp(
  kitDir: string,
  version: string,
  auth: string,
): Promise<void> {
  await writeKitModule(kitDir, {
    name: "mcp",
    version,
    files: {
      "src/features/mcp/module.ts": 'export default { key: "mcp" };\n',
      "src/features/mcp/auth.ts": auth,
    },
  });
}

async function makeFormat26Kit(targetFormat: number): Promise<string> {
  return makeTaggedKit(
    async (kitDir) => {
      await setGatoFormat(kitDir, targetFormat);
      await writeMcp(kitDir, "0.2.0", "export const authPlugins = [{}, {}];\n");
    },
    async (kitDir) => {
      await setGatoFormat(kitDir, 26);
      await writeMcp(kitDir, "0.1.0", "export const authPlugin = {};\n");
    },
  );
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

async function updateTo020(kitDir: string, dir: string) {
  return update({
    projectDir: dir,
    version: "0.2.0",
    baseKitDir: await cloneTag(kitDir, "0.1.0"),
    targetKitDir: await cloneTag(kitDir, "0.2.0"),
    dryRun: false,
    install: false,
    runner: async () => {},
    log: () => {},
  });
}

async function readGatoFormat(dir: string): Promise<number> {
  const state = JSON.parse(
    await readFile(join(dir, ".gato/state.json"), "utf8"),
  ) as { gatoFormat: number };
  return state.gatoFormat;
}

describe("update across the gatoFormat 27 bump", () => {
  it("a format 26 project whose module moves to authPlugins ends on 27 with the array in the registry", async () => {
    const kitDir = await makeFormat26Kit(27);
    const dir = await createProjectFromTag(kitDir, "app", ["mcp"]);
    expect(await readGatoFormat(dir)).toBe(26);
    expect(await readServerRegistry(dir)).toContain(
      'import { authPlugin as mcpAuthPlugin } from "@/features/mcp/auth";\n',
    );

    expect(await updateTo020(kitDir, dir)).toEqual({ exitCode: 0 });

    expect(await readGatoFormat(dir)).toBe(27);
    const registry = await readServerRegistry(dir);
    expect(registry).toContain(
      'import { authPlugins as mcpAuthPlugins } from "@/features/mcp/auth";\n',
    );
    expect(registry).not.toContain("mcpAuthPlugin }");
  });

  it("a target on gatoFormat 28 is refused with the update gato-cli message and changes nothing", async () => {
    const kitDir = await makeFormat26Kit(28);
    const dir = await createProjectFromTag(kitDir, "app", ["mcp"]);
    const before = await snapshotDir(dir, IGNORE);

    await expect(updateTo020(kitDir, dir)).rejects.toThrow(
      new Error(
        "This project uses GatoJS format 28; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
      ),
    );

    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
  });
});
