import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

let scratch = "";

const checkIgnoreExitCode = (relativePath: string) =>
  spawnSync("git", ["check-ignore", "--no-index", "-q", relativePath], {
    cwd: scratch,
  }).status;

beforeAll(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "gato-ignore-"));
  execFileSync("git", ["init", "-q"], { cwd: scratch });
  fs.copyFileSync(
    path.join(repoRoot, ".gitignore"),
    path.join(scratch, ".gitignore"),
  );
});

afterAll(() => {
  fs.rmSync(scratch, { recursive: true, force: true });
});

describe(".gitignore for the .gato directory", () => {
  it.each([".gato/phase", ".gato/tmp/x", ".gato/bin/other.js"])(
    "ignores the local file %s",
    (relativePath) => {
      expect(checkIgnoreExitCode(relativePath)).toBe(0);
    },
  );

  it.each([".gato/state.json", ".gato/bin/gato.mjs"])(
    "tracks %s",
    (relativePath) => {
      expect(checkIgnoreExitCode(relativePath)).toBe(1);
    },
  );
});
