import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { writeState } from "../../manifest/state.js";
import type { GatoState, ModuleManifest } from "../../manifest/schema.js";
import { doctorFiles } from "../doctor.js";

afterEach(async () => {
  await removeTempDirs();
});

function manifest(name: string, requiresCore?: string): ModuleManifest {
  return {
    name,
    version: "0.8.0",
    description: name,
    requires: [],
    files: [],
    dependencies: {},
    devDependencies: {},
    env: [],
    schemaRelations: [],
    compose: null,
    selfhostCompose: null,
    ciSteps: null,
    workspaces: [],
    scripts: {},
    verify: null,
    ...(requiresCore === undefined ? {} : { requiresCore }),
  };
}

function stateWith(coreVersion: string, requiresCore?: string): GatoState {
  return {
    kitVersion: "0.1.0",
    kitRepo: "https://github.com/webamigos/wa-kit.git",
    kitFormat: 13,
    project: { name: "App", slug: "app" },
    locales: ["pl", "en"],
    modules: {
      core: {
        version: coreVersion,
        manifest: manifest("core"),
        files: { "src/a.ts": createHash("sha256").update("x").digest("hex") },
      },
      "api-keys": {
        version: "0.8.0",
        manifest: manifest("api-keys", requiresCore),
        files: {},
      },
    },
    projectModules: {},
    ejected: {},
  };
}

async function run(state: GatoState) {
  const dir = await makeTempDir();
  await writeState(dir, state);
  await mkdir(dirname(join(dir, "src/a.ts")), { recursive: true });
  await writeFile(join(dir, "src/a.ts"), "x");
  const log = vi.fn<(line: string) => void>();
  const result = await doctorFiles({ projectDir: dir, cli: "gato", log });
  return { result, output: log.mock.calls.map(([line]) => line).join("\n") };
}

describe("doctorFiles: requiresCore", () => {
  it("reports the mismatch and exits 1 when core is older than the module requires", async () => {
    const { result, output } = await run(stateWith("0.60.8", ">=0.61.0"));
    expect(result).toEqual({ exitCode: 1 });
    expect(output).toContain(
      "module api-keys requires core >=0.61.0, installed 0.60.8",
    );
  });

  it("exits 0 when core is exactly at the lower bound", async () => {
    const { result, output } = await run(stateWith("0.61.0", ">=0.61.0"));
    expect(result).toEqual({ exitCode: 0 });
    expect(output).not.toContain("requires core");
  });

  it("exits 0 for a module without requiresCore", async () => {
    const { result } = await run(stateWith("0.60.8"));
    expect(result).toEqual({ exitCode: 0 });
  });
});

describe("doctorFiles: requiresCore without a core entry", () => {
  it("exits 0 and reports no mismatch when the state has no core module", async () => {
    const state = stateWith("0.60.8", ">=0.61.0");
    delete state.modules.core;
    const dir = await makeTempDir();
    await writeState(dir, state);
    const log = vi.fn<(line: string) => void>();
    const result = await doctorFiles({ projectDir: dir, cli: "gato", log });
    expect(result).toEqual({ exitCode: 0 });
    expect(log.mock.calls.map(([line]) => line).join("\n")).not.toContain(
      "requires core",
    );
  });
});
