import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, vi } from "vitest";
import { snapshotDir } from "../../__tests__/helpers.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";

export const runGenerate = vi.fn<(dir: string) => Promise<void>>(
  async () => {},
);

export function run(projectDir: string, argv: string[]) {
  return runNew({ argv, projectDir, kinds: SCAFFOLD_KINDS, runGenerate });
}

export async function runOk(projectDir: string, argv: string[]) {
  const outcome = await run(projectDir, [...argv, "--json"]);
  expect(JSON.parse(outcome.stdout)).toMatchObject({ ok: true });
  expect(outcome.exitCode).toBe(0);
  return JSON.parse(outcome.stdout);
}

export function read(projectDir: string, path: string): Promise<string> {
  return readFile(join(projectDir, path), "utf8");
}

export async function expectNothingWritten(
  projectDir: string,
  argv: string[],
  stderr: string,
): Promise<void> {
  const before = await snapshotDir(projectDir, []);
  runGenerate.mockClear();
  const outcome = await run(projectDir, argv);
  expect(outcome).toEqual({ exitCode: 1, stdout: "", stderr });
  expect(await snapshotDir(projectDir, [])).toEqual(before);
  expect(runGenerate).not.toHaveBeenCalled();
}

export function expectRefusal(
  projectDir: string,
  argv: string[],
  problem: string,
): Promise<void> {
  return expectNothingWritten(
    projectDir,
    argv,
    `Nothing was written:\n- ${problem}\n`,
  );
}
