import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createProjectFromTag,
  IGNORE,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
  snapshotDir,
  writeKitModule,
} from "../../__tests__/helpers.js";
import { cloneSourceVersion } from "../../source/fetch.js";
import { spawnRunner } from "../../process/runner.js";
import { update } from "../update.js";

vi.setConfig({ testTimeout: 30_000 });

afterEach(async () => {
  await removeTempDirs();
});

const CATALOG = "src/extension-points.generated.ts";
const CATALOG_PAGE = "EXTENSION_POINTS.md";

async function setGatoFormat(kitDir: string, format: number): Promise<void> {
  const path = join(kitDir, "gato/gato.json");
  const json = JSON.parse(await readFile(path, "utf8")) as Record<
    string,
    unknown
  >;
  json.gatoFormat = format;
  await writeFile(path, `${JSON.stringify(json, null, 2)}\n`);
}

async function writeApiKeys(
  kitDir: string,
  version: string,
  created: Record<string, unknown>,
): Promise<void> {
  await writeKitModule(kitDir, {
    name: "api-keys",
    version,
    files: {
      "src/features/api-keys/module.ts":
        'export default { key: "api-keys" };\n',
      "src/features/api-keys/events.ts": "export const events = {};\n",
      "src/features/api-keys/extension-points.json": `${JSON.stringify({
        stability: "stable",
        description: "API keys",
        events: { "api-keys.created": created },
      })}\n`,
    },
  });
}

async function makeFormat23Kit(targetFormat: number): Promise<string> {
  return makeTaggedKit(
    async (kitDir) => {
      await setGatoFormat(kitDir, targetFormat);
      await writeApiKeys(kitDir, "0.9.2", {
        stability: "stable",
        description: "A key was created",
        webhook: true,
      });
    },
    async (kitDir) => {
      await setGatoFormat(kitDir, 23);
      await writeApiKeys(kitDir, "0.9.1", {
        stability: "stable",
        description: "A key was created",
      });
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

async function readLines(dir: string, relative: string): Promise<string[]> {
  return (await readFile(join(dir, relative), "utf8")).split("\n");
}

async function readGatoFormat(dir: string): Promise<number> {
  const state = JSON.parse(
    await readFile(join(dir, ".gato/state.json"), "utf8"),
  ) as { gatoFormat: number };
  return state.gatoFormat;
}

describe("update across the gatoFormat 24 bump", () => {
  it("a project on gatoFormat 23 gets the webhook flag of a module event in both catalogs and ends on 24", async () => {
    const kitDir = await makeFormat23Kit(24);
    const dir = await createProjectFromTag(kitDir, "app", ["api-keys"]);
    expect(await readGatoFormat(dir)).toBe(23);
    expect(await readLines(dir, CATALOG)).toContain(
      '    { key: "api-keys.created", module: "api-keys", stability: "stable", description: "A key was created" },',
    );

    const result = await updateTo020(kitDir, dir);

    expect(result).toEqual({ exitCode: 0 });
    expect(await readGatoFormat(dir)).toBe(24);
    expect(await readLines(dir, CATALOG)).toContain(
      '    { key: "api-keys.created", module: "api-keys", stability: "stable", description: "A key was created", webhook: true },',
    );
    expect(await readLines(dir, CATALOG_PAGE)).toContain(
      "| `api-keys.created` | api-keys | stable | A key was created | yes |",
    );
  });

  it("a project without the module ends on 24 and lists no webhook event", async () => {
    const kitDir = await makeFormat23Kit(24);
    const dir = await createProjectFromTag(kitDir, "app", []);

    const result = await updateTo020(kitDir, dir);

    expect(result).toEqual({ exitCode: 0 });
    expect(await readGatoFormat(dir)).toBe(24);
    expect((await readLines(dir, CATALOG)).join("\n")).not.toContain(
      "webhook: true",
    );
  });

  it("a target on gatoFormat 28 is refused with the update gato-cli message and changes nothing", async () => {
    const kitDir = await makeFormat23Kit(28);
    const dir = await createProjectFromTag(kitDir, "app", ["api-keys"]);
    const before = await snapshotDir(dir, IGNORE);

    await expect(updateTo020(kitDir, dir)).rejects.toThrow(
      new Error(
        "This project uses GatoJS format 28; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
      ),
    );

    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
  });
});
