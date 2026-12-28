import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readServerRegistry } from "../../__tests__/auth-plugins-kit.js";
import {
  commitAll,
  createProjectFromTag,
  IGNORE,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
  snapshotDir,
  writeKitModule,
} from "../../__tests__/helpers.js";
import { addProjectModule } from "../../__tests__/nav-icons-kit.js";
import { generate } from "../../generate/index.js";
import { spawnRunner } from "../../process/runner.js";
import { cloneSourceVersion } from "../../source/fetch.js";
import { update } from "../update.js";

vi.setConfig({ testTimeout: 30_000 });

const EMPTY_LIST = "export const moduleWorkflows: never[] = [];\n";
const INVOICES_LIST =
  'export const moduleWorkflows = enabledModuleEntries([{ module: "invoices", value: { load: () => import("@/features/invoices/workflows") } }], gatoConfig);\n';
const MODULE_FILE = {
  "src/features/invoices/module.ts": 'export default { key: "invoices" };\n',
};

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

async function makeFormat27Kit(targetFormat: number): Promise<string> {
  return makeTaggedKit(
    async (kitDir) => {
      await setGatoFormat(kitDir, targetFormat);
      await writeKitModule(kitDir, {
        name: "invoices",
        version: "0.2.0",
        files: {
          ...MODULE_FILE,
          "src/features/invoices/workflows.ts":
            "export const workflows = [];\n",
        },
      });
    },
    async (kitDir) => {
      await setGatoFormat(kitDir, 27);
      await writeKitModule(kitDir, {
        name: "invoices",
        version: "0.1.0",
        files: MODULE_FILE,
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

async function updateTo020(
  kitDir: string,
  dir: string,
  log: (line: string) => void = () => {},
) {
  return update({
    projectDir: dir,
    version: "0.2.0",
    baseKitDir: await cloneTag(kitDir, "0.1.0"),
    targetKitDir: await cloneTag(kitDir, "0.2.0"),
    dryRun: false,
    install: false,
    runner: async () => {},
    log,
  });
}

async function readGatoFormat(dir: string): Promise<number> {
  const state = JSON.parse(
    await readFile(join(dir, ".gato/state.json"), "utf8"),
  ) as { gatoFormat: number };
  return state.gatoFormat;
}

describe("update across the gatoFormat 28 bump", () => {
  it("a format 27 project whose module gains workflows.ts ends on 28 with its workflows in the registry", async () => {
    const kitDir = await makeFormat27Kit(28);
    const dir = await createProjectFromTag(kitDir, "app", ["invoices"]);
    expect(await readGatoFormat(dir)).toBe(27);

    expect(await updateTo020(kitDir, dir)).toEqual({ exitCode: 0 });

    expect(await readGatoFormat(dir)).toBe(28);
    const registry = await readServerRegistry(dir);
    expect(registry).toContain(INVOICES_LIST);
    expect((await generate(dir)).changed).toEqual([]);
  });

  it("a format 27 project without workflows ends on 28 with an empty list", async () => {
    const kitDir = await makeFormat27Kit(28);
    const dir = await createProjectFromTag(kitDir, "app", []);

    expect(await updateTo020(kitDir, dir)).toEqual({ exitCode: 0 });

    expect(await readGatoFormat(dir)).toBe(28);
    expect(await readServerRegistry(dir)).toContain(EMPTY_LIST);
    expect((await generate(dir)).changed).toEqual([]);
  });

  it("a project with its own workflows.ts that registers nothing ends on 28 and is told what the file needs", async () => {
    const kitDir = await makeFormat27Kit(28);
    const dir = await createProjectFromTag(kitDir, "app", []);
    await addProjectModule(
      dir,
      "requests",
      'export default { key: "requests" };\n',
    );
    const file = join(dir, "src/features/requests/workflows.ts");
    await writeFile(file, "export const requestSteps = [];\n");
    await commitAll(dir, "add requests");
    const lines: string[] = [];

    expect(
      await updateTo020(kitDir, dir, (line) => {
        lines.push(line);
      }),
    ).toEqual({ exitCode: 0 });

    expect(await readGatoFormat(dir)).toBe(28);
    expect(await readServerRegistry(dir)).toContain(EMPTY_LIST);
    expect(await readFile(file, "utf8")).toBe(
      "export const requestSteps = [];\n",
    );
    expect(lines).toContain(
      "src/features/requests/workflows.ts is not registered: it does not export workflows. Write: export const workflows = defineWorkflows([...]), or rename the file if it registers no workflows.",
    );
  });

  it("a target on gatoFormat 29 is refused with the update gato-cli message and changes nothing", async () => {
    const kitDir = await makeFormat27Kit(29);
    const dir = await createProjectFromTag(kitDir, "app", ["invoices"]);
    const before = await snapshotDir(dir, IGNORE);

    await expect(updateTo020(kitDir, dir)).rejects.toThrow(
      new Error(
        "This project uses GatoJS format 29; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
      ),
    );

    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
  });
});
