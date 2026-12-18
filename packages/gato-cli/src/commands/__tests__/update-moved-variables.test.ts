import { execFile } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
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

const exec = promisify(execFile);

afterEach(async () => {
  await removeTempDirs();
});

const HINT =
  "MAILX_API_KEY is now read by module mail-x, which is not installed: run npm run gato -- add mail-x";

async function addMailXModule(kitDir: string): Promise<void> {
  await writeKitModule(kitDir, {
    name: "mail-x",
    version: "0.1.0",
    files: { "src/features/mail-x/index.ts": "export const mailX = true;\n" },
  });
  const path = join(kitDir, "gato/modules/mail-x.json");
  const manifest = JSON.parse(await readFile(path, "utf8")) as Record<
    string,
    unknown
  >;
  manifest.env = [{ name: "MAILX_API_KEY", example: "" }];
  await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`);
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

async function runUpdate(env: (dir: string) => Promise<void>) {
  const kitDir = await makeTaggedKit(addMailXModule);
  const dir = await createProjectFromTag(kitDir, "app", []);
  await env(dir);
  await exec("git", ["-C", dir, "add", "-A"]);
  await exec(
    "git",
    ["-C", dir, "commit", "-q", "--no-verify", "-m", "env"],
    {},
  ).catch(() => undefined);
  const log = vi.fn<(line: string) => void>();
  let thrown: unknown = null;
  let result: { exitCode: number } | null = null;
  try {
    result = await update({
      projectDir: dir,
      version: "0.2.0",
      baseKitDir: await cloneTag(kitDir, "0.1.0"),
      targetKitDir: await cloneTag(kitDir, "0.2.0"),
      dryRun: false,
      install: false,
      runner: async () => {},
      log,
    });
  } catch (error) {
    thrown = error;
  }
  return { lines: log.mock.calls.map(([line]) => line), thrown, result };
}

describe("update: variables that moved to an uninstalled module", () => {
  it("prints the hint for a variable the project sets in .env", async () => {
    const { lines, thrown, result } = await runUpdate(async (dir) => {
      await writeFile(join(dir, ".env"), "MAILX_API_KEY=re_secret_value\n");
    });
    expect(thrown).toBeNull();
    expect(result).toEqual({ exitCode: 0 });
    expect(lines).toContain(HINT);
    expect(lines.join("\n")).not.toContain("re_secret_value");
  });

  it("prints no hint when the variable is empty in .env", async () => {
    const { lines } = await runUpdate(async (dir) => {
      await writeFile(join(dir, ".env"), "MAILX_API_KEY=\n");
    });
    expect(lines).not.toContain(HINT);
  });

  it("prints no hint and does not fail when the project has no .env", async () => {
    const { lines, thrown, result } = await runUpdate(async (dir) => {
      await rm(join(dir, ".env"), { force: true });
    });
    expect(thrown).toBeNull();
    expect(result).toEqual({ exitCode: 0 });
    expect(lines).not.toContain(HINT);
  });

  it("continues without hints and leaks no value when .env is unreadable", async () => {
    const { lines, thrown, result } = await runUpdate(async (dir) => {
      await rm(join(dir, ".env"), { force: true });
      await mkdir(join(dir, ".env"));
      await writeFile(join(dir, ".env", "MAILX_API_KEY"), "re_secret_value\n");
    });
    expect(thrown).toBeNull();
    expect(result).toEqual({ exitCode: 0 });
    expect(lines).not.toContain(HINT);
    expect(lines.join("\n")).not.toContain("re_secret_value");
  });
});
