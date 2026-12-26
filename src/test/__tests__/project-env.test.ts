import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearProjectEnv } from "../project-env";

let directory: string;

function writeEnvFile(name: string, lines: readonly string[]) {
  writeFileSync(path.join(directory, name), `${lines.join("\n")}\n`);
}

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "gato-project-env-"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(directory, { recursive: true, force: true });
});

describe("clearProjectEnv", () => {
  it("removes the variables that .env and .env.local declare", () => {
    vi.stubEnv("PROBE_FROM_ENV", "a");
    vi.stubEnv("PROBE_FROM_LOCAL", "b");
    writeEnvFile(".env", ["PROBE_FROM_ENV=a"]);
    writeEnvFile(".env.local", ["PROBE_FROM_LOCAL=b"]);

    clearProjectEnv(directory);

    expect(process.env).not.toHaveProperty("PROBE_FROM_ENV");
    expect(process.env).not.toHaveProperty("PROBE_FROM_LOCAL");
  });

  it("removes a declared variable whose current value differs from the file", () => {
    vi.stubEnv("PROBE_FROM_ENV", "from the shell");
    writeEnvFile(".env", ["PROBE_FROM_ENV=from the file"]);

    clearProjectEnv(directory);

    expect(process.env).not.toHaveProperty("PROBE_FROM_ENV");
  });

  it("reads exported, quoted and empty entries, and skips comments", () => {
    vi.stubEnv("PROBE_EXPORTED", "a");
    vi.stubEnv("PROBE_QUOTED", "b # c");
    vi.stubEnv("PROBE_EMPTY", "");
    vi.stubEnv("PROBE_COMMENTED", "kept");
    writeEnvFile(".env", [
      "export PROBE_EXPORTED=a",
      'PROBE_QUOTED="b # c"',
      "PROBE_EMPTY=",
      "# PROBE_COMMENTED=x",
    ]);

    clearProjectEnv(directory);

    expect(process.env).not.toHaveProperty("PROBE_EXPORTED");
    expect(process.env).not.toHaveProperty("PROBE_QUOTED");
    expect(process.env).not.toHaveProperty("PROBE_EMPTY");
    expect(process.env.PROBE_COMMENTED).toBe("kept");
  });

  it("keeps the variables that no file declares", () => {
    vi.stubEnv("PROBE_UNDECLARED", "kept");
    writeEnvFile(".env", ["PROBE_FROM_ENV=a"]);

    clearProjectEnv(directory);

    expect(process.env.PROBE_UNDECLARED).toBe("kept");
  });

  it("keeps the variables that the test run sets itself", () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("TARGET_ENV", "test");
    vi.stubEnv("LOG_LEVEL", "silent");
    writeEnvFile(".env", [
      "NODE_ENV=development",
      "TARGET_ENV=staging",
      "LOG_LEVEL=debug",
    ]);

    clearProjectEnv(directory);

    expect(process.env.NODE_ENV).toBe("test");
    expect(process.env.TARGET_ENV).toBe("test");
    expect(process.env.LOG_LEVEL).toBe("silent");
  });

  it("changes nothing in a directory without env files", () => {
    vi.stubEnv("PROBE_UNDECLARED", "kept");

    expect(() => clearProjectEnv(directory)).not.toThrow();
    expect(process.env.PROBE_UNDECLARED).toBe("kept");
  });

  it("gives the variables back when the test unstubs the environment", () => {
    process.env.PROBE_RESTORED = "original";
    writeEnvFile(".env", ["PROBE_RESTORED=original"]);

    try {
      clearProjectEnv(directory);
      expect(process.env).not.toHaveProperty("PROBE_RESTORED");

      vi.unstubAllEnvs();
      expect(process.env.PROBE_RESTORED).toBe("original");
    } finally {
      delete process.env.PROBE_RESTORED;
    }
  });
});
