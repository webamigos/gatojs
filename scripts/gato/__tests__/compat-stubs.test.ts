// @vitest-environment node
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function readJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(repoRoot, relativePath), "utf8"));
}

describe("the kit/kit.json compatibility stub", () => {
  it("has exactly the keys old CLIs require, in their order", () => {
    expect(Object.keys(readJson("kit/kit.json"))).toEqual([
      "version",
      "repo",
      "kitFormat",
      "kitOnly",
      "placeholders",
      "placeholderFiles",
      "generatedFiles",
      "managedFiles",
    ]);
  });

  it("marks every file as repository-only", () => {
    expect(readJson("kit/kit.json").kitOnly).toEqual(["**"]);
  });

  it("carries the version and format of gato/gato.json", () => {
    const stub = readJson("kit/kit.json");
    const gato = readJson("gato/gato.json");
    expect({ version: stub.version, kitFormat: stub.kitFormat }).toEqual({
      version: gato.version,
      kitFormat: gato.gatoFormat,
    });
  });
});

describe("the kit/modules compatibility stubs", () => {
  it.each([
    "api-keys",
    "audit-logs",
    "core",
    "encryption",
    "jobs",
    "legal",
    "uploads",
  ])(
    "kit/modules/%s.json equals the identity fields of the real manifest",
    (name) => {
      const real = readJson(`gato/modules/${name}.json`);
      expect(readJson(`kit/modules/${name}.json`)).toStrictEqual({
        name,
        version: real.version,
        description: real.description,
        requires: real.requires,
      });
    },
  );
});

describe("gatoOnly in gato/gato.json", () => {
  it.each(["kit/**", ".wa/**"])("keeps %s out of projects", (pattern) => {
    expect(readJson("gato/gato.json").gatoOnly).toContain(pattern);
  });
});

describe("the error-only .wa/bin/wa.mjs", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(tmpdir(), "gato-compat-stub-"));
    mkdirSync(path.join(tempDir, ".wa", "bin"), { recursive: true });
    mkdirSync(path.join(tempDir, "kit"));
    copyFileSync(
      path.join(repoRoot, ".wa/bin/wa.mjs"),
      path.join(tempDir, ".wa/bin/wa.mjs"),
    );
    writeFileSync(
      path.join(tempDir, "kit/kit.json"),
      `${JSON.stringify(
        {
          version: "0.59.0",
          repo: "https://github.com/webamigos/gatojs.git",
          kitFormat: 13,
          kitOnly: ["**"],
          placeholders: {},
          placeholderFiles: [],
          generatedFiles: [],
          managedFiles: [],
        },
        null,
        2,
      )}\n`,
    );
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  function runOldUpdate(cwd: string) {
    return spawnSync(
      process.execPath,
      [
        path.join(tempDir, ".wa/bin/wa.mjs"),
        "update",
        "9.9.9",
        "--from-kit",
        "x",
        "--kit",
        "y",
      ],
      { cwd, encoding: "utf8" },
    );
  }

  it("stops an old update with exit code 1 and the move message naming the stub version", () => {
    const result = runOldUpdate(tempDir);
    expect({ status: result.status, stderr: result.stderr }).toEqual({
      status: 1,
      stderr:
        "GatoJS 0.59.0 moved to the .gato/ layout. Update with the new CLI: npx gato-cli@latest update 0.59.0\n",
    });
  });

  it("reads the stub next to itself, not from the working directory", () => {
    const result = runOldUpdate(tmpdir());
    expect({ status: result.status, stderr: result.stderr }).toEqual({
      status: 1,
      stderr:
        "GatoJS 0.59.0 moved to the .gato/ layout. Update with the new CLI: npx gato-cli@latest update 0.59.0\n",
    });
  });

  it("prints nothing on stdout", () => {
    expect(runOldUpdate(tempDir).stdout).toBe("");
  });
});
