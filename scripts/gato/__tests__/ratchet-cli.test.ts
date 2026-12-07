import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const directories: string[] = [];

afterEach(() => {
  for (const dir of directories.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function run(skipContent: string) {
  const dir = mkdtempSync(path.join(tmpdir(), "ratchet-cli-"));
  directories.push(dir);
  const files: Record<string, string> = {
    "mutation-gate.json": JSON.stringify({ critical: [], allowed: [] }),
    "ratchet-floor.json": JSON.stringify({
      strykerBreak: 75,
      critical: [],
      allowedPerFile: {},
      legacyAllowlist: [],
    }),
    "stryker.config.json": JSON.stringify({ thresholds: { break: 75 } }),
    ".gato/ratchet-skip.json": skipContent,
  };
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), content);
  }
  const tsx = path.resolve(__dirname, "../../../node_modules/.bin/tsx");
  const script = path.resolve(__dirname, "../ratchet.ts");
  return spawnSync(tsx, [script, "--list"], { cwd: dir, encoding: "utf8" });
}

describe("ratchet.ts --list", () => {
  it("exits 1 naming the file when the skip file is corrupt", () => {
    const result = run("{");
    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`).toContain(
      "Invalid .gato/ratchet-skip.json",
    );
  });

  it("exits 1 when the skip file has a wrong shape", () => {
    const result = run('{"failures":[],"skipped":"x"}');
    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`).toContain(
      "Invalid .gato/ratchet-skip.json",
    );
  });
});
