// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const tsx = path.join(repoRoot, "node_modules/.bin/tsx");
const script = path.join(repoRoot, "scripts/task-mode.ts");

const TIMEOUT = 60_000;

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "task-mode-"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function run() {
  return spawnSync(tsx, [script], { cwd: dir, encoding: "utf8" });
}

function markAsGatoRepository() {
  fs.mkdirSync(path.join(dir, "gato"));
  fs.writeFileSync(path.join(dir, "gato/gato.json"), "{}");
}

describe("task-mode script", () => {
  it(
    "prints strict in a directory with gato/gato.json",
    () => {
      markAsGatoRepository();
      const result = run();
      expect(result.stdout).toBe("strict\n");
      expect(result.status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "stays strict in the gato repository despite a light declaration",
    () => {
      markAsGatoRepository();
      fs.writeFileSync(
        path.join(dir, "AGENTS.project.md"),
        "Task mode: light\n",
      );
      const result = run();
      expect(result.stdout).toBe("strict\n");
      expect(result.status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "prints light in a project without AGENTS.project.md",
    () => {
      const result = run();
      expect(result.stdout).toBe("light\n");
      expect(result.status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "prints strict when AGENTS.project.md declares it",
    () => {
      fs.writeFileSync(
        path.join(dir, "AGENTS.project.md"),
        "Task mode: strict\n",
      );
      const result = run();
      expect(result.stdout).toBe("strict\n");
      expect(result.status).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "fails with a message on stderr for an unknown mode",
    () => {
      fs.writeFileSync(
        path.join(dir, "AGENTS.project.md"),
        "Task mode: fast\n",
      );
      const result = run();
      expect(result.stderr).toContain('unknown task mode "fast"');
      expect(result.stdout).toBe("");
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );

  it(
    "fails for conflicting declarations",
    () => {
      fs.writeFileSync(
        path.join(dir, "AGENTS.project.md"),
        "Task mode: strict\nTask mode: light\n",
      );
      const result = run();
      expect(result.stderr).toContain(
        "names more than one task mode (strict, light)",
      );
      expect(result.status).toBe(1);
    },
    TIMEOUT,
  );
});
