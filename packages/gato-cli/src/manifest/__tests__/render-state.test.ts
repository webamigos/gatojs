import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { renderState, writeState } from "../state.js";
import type { GatoState, ModuleManifest } from "../schema.js";

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "gato-render-state-"));
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

function manifest(name: string, files: string[]): ModuleManifest {
  return {
    name,
    version: "1.0.0",
    description: name,
    requires: [],
    files,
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
  };
}

const STATE: GatoState = {
  kitVersion: "0.119.0",
  kitRepo: "https://github.com/webamigos/gatojs.git",
  kitFormat: 21,
  project: { name: "Notes App", slug: "notes-app" },
  locales: ["en", "pl"],
  defaultLocale: "en",
  modules: {
    uploads: {
      version: "1.0.0",
      manifest: manifest("uploads", ["src/features/uploads/**"]),
      files: { "src/features/uploads/module.ts": "u1" },
    },
    core: {
      version: "1.0.0",
      manifest: manifest("core", ["src/features/dashboard/**"]),
      files: { "src/features/dashboard/module.ts": "c1" },
    },
  },
  projectModules: {
    zeta: { manifest: manifest("zeta", ["src/features/zeta/**"]) },
    notes: { manifest: manifest("notes", ["src/features/notes/**"]) },
  },
  ejected: {
    "src/b.ts": { reason: "second", ejectedAt: "2026-12-02T00:00:00.000Z" },
    "src/a.ts": { reason: "first", ejectedAt: "2026-12-01T00:00:00.000Z" },
  },
};

const MANIFEST_TAIL = `        "dependencies": {},
        "devDependencies": {},
        "env": [],
        "schemaRelations": [],
        "compose": null,
        "selfhostCompose": null,
        "ciSteps": null,
        "workspaces": [],
        "scripts": {},
        "verify": null
      }`;

const EXPECTED = `{
  "gatoVersion": "0.119.0",
  "gatoRepo": "https://github.com/webamigos/gatojs.git",
  "gatoFormat": 21,
  "project": {
    "name": "Notes App",
    "slug": "notes-app"
  },
  "locales": [
    "en",
    "pl"
  ],
  "defaultLocale": "en",
  "modules": {
    "core": {
      "version": "1.0.0",
      "manifest": {
        "name": "core",
        "version": "1.0.0",
        "description": "core",
        "requires": [],
        "files": [
          "src/features/dashboard/**"
        ],
${MANIFEST_TAIL},
      "files": {
        "src/features/dashboard/module.ts": "c1"
      }
    },
    "uploads": {
      "version": "1.0.0",
      "manifest": {
        "name": "uploads",
        "version": "1.0.0",
        "description": "uploads",
        "requires": [],
        "files": [
          "src/features/uploads/**"
        ],
${MANIFEST_TAIL},
      "files": {
        "src/features/uploads/module.ts": "u1"
      }
    }
  },
  "projectModules": {
    "notes": {
      "manifest": {
        "name": "notes",
        "version": "1.0.0",
        "description": "notes",
        "requires": [],
        "files": [
          "src/features/notes/**"
        ],
${MANIFEST_TAIL}
    },
    "zeta": {
      "manifest": {
        "name": "zeta",
        "version": "1.0.0",
        "description": "zeta",
        "requires": [],
        "files": [
          "src/features/zeta/**"
        ],
${MANIFEST_TAIL}
    }
  },
  "ejected": {
    "src/a.ts": {
      "reason": "first",
      "ejectedAt": "2026-12-01T00:00:00.000Z"
    },
    "src/b.ts": {
      "reason": "second",
      "ejectedAt": "2026-12-02T00:00:00.000Z"
    }
  }
}
`;

describe("renderState", () => {
  it("returns the canonical state text with sorted modules, project modules and ejected files", () => {
    expect(renderState(STATE)).toBe(EXPECTED);
  });

  it("is the exact text writeState writes", async () => {
    await writeState(tmp, STATE);
    expect(await readFile(join(tmp, ".gato/state.json"), "utf8")).toBe(
      EXPECTED,
    );
  });
});

describe("writeState", () => {
  it("still writes the canonical bytes after the refactor", async () => {
    await writeState(tmp, STATE);
    expect(await readFile(join(tmp, ".gato/state.json"), "utf8")).toBe(
      EXPECTED,
    );
  });
});
