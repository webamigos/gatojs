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

function withProjectModule(
  coreVersion: string,
  requiresCore?: string,
): GatoState {
  const state = stateWith(coreVersion);
  state.projectModules.crm = {
    manifest: {
      ...manifest("crm", requiresCore),
      files: ["src/features/crm/**"],
    },
  };
  return state;
}

describe("doctorFiles: requiresCore of project modules", () => {
  it("reports the mismatch and exits 1 when core is older than a project module requires", async () => {
    const { result, output } = await run(
      withProjectModule("0.61.0", ">=0.62.0"),
    );
    expect(result).toEqual({ exitCode: 1 });
    expect(output).toContain(
      "module crm requires core >=0.62.0, installed 0.61.0",
    );
  });

  it("exits 0 and reports nothing when the project module range is satisfied", async () => {
    const { result, output } = await run(
      withProjectModule("0.61.0", ">=0.60.0"),
    );
    expect(result).toEqual({ exitCode: 0 });
    expect(output).not.toContain("requires core");
  });

  it("exits 0 for a project module without requiresCore", async () => {
    const { result } = await run(withProjectModule("0.61.0"));
    expect(result).toEqual({ exitCode: 0 });
  });
});
