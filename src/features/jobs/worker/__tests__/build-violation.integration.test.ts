import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const root = process.cwd();
const TSX = path.join(root, "node_modules", ".bin", "tsx");
const BUILD = path.join(root, "src/features/jobs/worker/build.ts");

let project: string;

function build(entrySource: string) {
  const workerDir = path.join(project, "src/features/jobs/worker");
  mkdirSync(workerDir, { recursive: true });
  writeFileSync(path.join(workerDir, "main.ts"), entrySource);
  symlinkSync(
    path.join(root, "node_modules"),
    path.join(project, "node_modules"),
  );
  return spawnSync(TSX, [BUILD], {
    cwd: project,
    env: process.env,
    encoding: "utf8",
    timeout: 120_000,
  });
}

beforeEach(() => {
  project = mkdtempSync(path.join(os.tmpdir(), "t9a-build-violation-"));
});

afterEach(() => {
  rmSync(project, { recursive: true, force: true });
});

describe("worker:build on a bundle-check violation", () => {
  it("exits 1 and leaves no .worker/worker.mjs behind", () => {
    const result = build('import "react";\nexport const x = 1;\n');

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("imports React");
    expect(existsSync(path.join(project, ".worker", "worker.mjs"))).toBe(false);
  }, 130_000);

  it("writes .worker/worker.mjs when the graph is clean", () => {
    const result = build("export const x = 1;\n");

    expect(result.status).toBe(0);
    expect(existsSync(path.join(project, ".worker", "worker.mjs"))).toBe(true);
  }, 130_000);
});
