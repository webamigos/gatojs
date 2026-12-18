import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createProjectFromTag,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
  writeKitModule,
} from "../../__tests__/helpers.js";
import { cloneSourceVersion } from "../../source/fetch.js";
import { spawnRunner } from "../../process/runner.js";
import { update } from "../update.js";

vi.setConfig({ testTimeout: 30_000 });

const git = promisify(execFile);

afterEach(async () => {
  await removeTempDirs();
});

const HINT =
  "RESEND_API_KEY is now read by module mail-resend, which is not installed: run npm run gato -- add mail-resend";

async function editJson(
  dir: string,
  relative: string,
  edit: (json: Record<string, unknown>) => void,
): Promise<void> {
  const path = join(dir, relative);
  const json = JSON.parse(await readFile(path, "utf8")) as Record<
    string,
    unknown
  >;
  edit(json);
  await writeFile(path, `${JSON.stringify(json, null, 2)}\n`);
}

async function makeFormat20To21Kit(): Promise<string> {
  return makeTaggedKit(
    async (kitDir) => {
      await editJson(kitDir, "gato/gato.json", (json) => {
        json.gatoFormat = 21;
      });
      await writeKitModule(kitDir, {
        name: "mail-resend",
        version: "0.1.0",
        files: {
          "src/features/mail-resend/module.ts":
            'export default { key: "mail-resend" };\n',
        },
      });
      await editJson(kitDir, "gato/modules/mail-resend.json", (json) => {
        json.env = [{ name: "RESEND_API_KEY", example: "", required: false }];
      });
    },
    async (kitDir) => {
      await editJson(kitDir, "gato/gato.json", (json) => {
        json.gatoFormat = 20;
      });
    },
  );
}

async function writeEnv(dir: string, content: string): Promise<void> {
  await writeFile(join(dir, ".env"), content);
  await git("git", ["-C", dir, "add", "-A"]);
  await git("git", ["-C", dir, "commit", "-q", "--no-verify", "-m", "env"]);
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

async function updateTo020(kitDir: string, dir: string, lines: string[]) {
  return update({
    projectDir: dir,
    version: "0.2.0",
    baseKitDir: await cloneTag(kitDir, "0.1.0"),
    targetKitDir: await cloneTag(kitDir, "0.2.0"),
    dryRun: false,
    install: false,
    runner: async () => {},
    log: (line: string) => lines.push(line),
  });
}

describe("update across the gatoFormat 21 bump", () => {
  it("a project on gatoFormat 20 with RESEND_API_KEY in .env updates to 21 and prints the add mail-resend hint", async () => {
    const kitDir = await makeFormat20To21Kit();
    const dir = await createProjectFromTag(kitDir, "app", []);
    await writeEnv(dir, "RESEND_API_KEY=re_1\n");
    const lines: string[] = [];

    const result = await updateTo020(kitDir, dir, lines);

    expect(result).toEqual({ exitCode: 0 });
    expect(lines).toContain(HINT);
    const state = JSON.parse(
      await readFile(join(dir, ".gato/state.json"), "utf8"),
    ) as { gatoFormat: number };
    expect(state.gatoFormat).toBe(21);
  });

  it("a project without RESEND_API_KEY updates to 21 and prints no hint", async () => {
    const kitDir = await makeFormat20To21Kit();
    const dir = await createProjectFromTag(kitDir, "app", []);
    const lines: string[] = [];

    const result = await updateTo020(kitDir, dir, lines);

    expect(result).toEqual({ exitCode: 0 });
    expect(lines.filter((line) => line.includes("mail-resend"))).toEqual([]);
    const state = JSON.parse(
      await readFile(join(dir, ".gato/state.json"), "utf8"),
    ) as { gatoFormat: number };
    expect(state.gatoFormat).toBe(21);
  });

  it("a project with an empty RESEND_API_KEY prints no hint", async () => {
    const kitDir = await makeFormat20To21Kit();
    const dir = await createProjectFromTag(kitDir, "app", []);
    await writeEnv(dir, "RESEND_API_KEY=\n");
    const lines: string[] = [];

    const result = await updateTo020(kitDir, dir, lines);

    expect(result).toEqual({ exitCode: 0 });
    expect(lines.filter((line) => line.includes("mail-resend"))).toEqual([]);
  });
});
