import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import { kitSync } from "../kit-sync.js";
import { stateSync } from "../state-sync.js";

const fixturesDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../__tests__/fixtures",
);

const STUB_CONFIG_KEYS = [
  "version",
  "repo",
  "kitFormat",
  "kitOnly",
  "placeholders",
  "placeholderFiles",
  "generatedFiles",
  "managedFiles",
];

const STUB_MANIFEST_KEYS = ["name", "version", "description", "requires"];

const STUB_CONFIG_2_0_0 = {
  version: "2.0.0",
  repo: "https://github.com/webamigos/gatojs.git",
  kitFormat: 13,
  kitOnly: ["**"],
  placeholders: {
    projectName: "WA App",
    projectSlug: "wa-app",
    projectSnake: "wa_app",
  },
  placeholderFiles: [],
  generatedFiles: [],
  managedFiles: [],
};

const CORE_STUB = {
  name: "core",
  version: "1.5.0",
  description: "Core fixture",
  requires: [],
};

const AUDIT_LOGS_STUB = {
  name: "audit-logs",
  version: "0.4.0",
  description: "Audit log fixture",
  requires: ["core"],
};

let dir: string;

async function copyFixture(name: string): Promise<string> {
  const target = join(await makeTempDir("gato-state-sync-"), name);
  await cp(join(fixturesDir, name), target, { recursive: true });
  return target;
}

async function readJson(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(join(dir, path), "utf8")) as Record<
    string,
    unknown
  >;
}

async function editJson(
  path: string,
  edit: (json: Record<string, unknown>) => void,
): Promise<void> {
  const json = await readJson(path);
  edit(json);
  await writeFile(join(dir, path), `${JSON.stringify(json, null, 2)}\n`);
}

async function stubModuleFiles(): Promise<string[]> {
  return (await readdir(join(dir, "kit/modules"))).sort();
}

afterEach(async () => {
  await removeTempDirs();
});

describe("stateSync on a gato/ checkout", () => {
  beforeEach(async () => {
    dir = await copyFixture("gato-source");
    await rm(join(dir, "kit"), { recursive: true });
  });

  it("writes kit/kit.json equal to the compatibility stub of version 2.0.0 and format 13", async () => {
    await stateSync(dir);
    expect(await readJson("kit/kit.json")).toEqual(STUB_CONFIG_2_0_0);
  });

  it("writes the kit/kit.json keys in the order of the old kit config schema", async () => {
    await stateSync(dir);
    expect(Object.keys(await readJson("kit/kit.json"))).toEqual(
      STUB_CONFIG_KEYS,
    );
  });

  it("sets kitOnly of the stub to ** whatever gatoOnly says", async () => {
    await stateSync(dir);
    expect((await readJson("kit/kit.json")).kitOnly).toEqual(["**"]);
  });

  it("writes no seedFiles into the stub when gato/gato.json declares some", async () => {
    await editJson("gato/gato.json", (json) => {
      json.seedFiles = ["src/i18n/config.ts"];
    });
    await stateSync(dir);
    expect(Object.keys(await readJson("kit/kit.json"))).toEqual(
      STUB_CONFIG_KEYS,
    );
  });

  it("copies the version of gato/gato.json into the stub", async () => {
    await editJson("gato/gato.json", (json) => {
      json.version = "2.1.0";
    });
    await stateSync(dir);
    expect((await readJson("kit/kit.json")).version).toBe("2.1.0");
  });

  it("copies gatoFormat of gato/gato.json into kitFormat of the stub", async () => {
    await editJson("gato/gato.json", (json) => {
      json.gatoFormat = 14;
    });
    await stateSync(dir);
    expect((await readJson("kit/kit.json")).kitFormat).toBe(14);
  });

  it("copies the repo and the placeholders of gato/gato.json into the stub", async () => {
    await editJson("gato/gato.json", (json) => {
      json.repo = "https://example.com/fork.git";
      json.placeholders = {
        projectName: "Acme",
        projectSlug: "acme",
        projectSnake: "acme",
      };
    });
    await stateSync(dir);
    const stub = await readJson("kit/kit.json");
    expect(stub.repo).toBe("https://example.com/fork.git");
    expect(stub.placeholders).toEqual({
      projectName: "Acme",
      projectSlug: "acme",
      projectSnake: "acme",
    });
  });

  it("leaves placeholderFiles, generatedFiles and managedFiles of the stub empty", async () => {
    await stateSync(dir);
    const stub = await readJson("kit/kit.json");
    expect(stub.placeholderFiles).toEqual([]);
    expect(stub.generatedFiles).toEqual([]);
    expect(stub.managedFiles).toEqual([]);
  });

  it("writes exactly core.json and audit-logs.json into kit/modules", async () => {
    await stateSync(dir);
    expect(await stubModuleFiles()).toEqual(["audit-logs.json", "core.json"]);
  });

  it("writes each stub manifest with only name, version, description and requires", async () => {
    await stateSync(dir);
    expect(await readJson("kit/modules/core.json")).toEqual(CORE_STUB);
    expect(await readJson("kit/modules/audit-logs.json")).toEqual(
      AUDIT_LOGS_STUB,
    );
  });

  it("writes the stub manifest keys in the order name, version, description, requires", async () => {
    await stateSync(dir);
    expect(Object.keys(await readJson("kit/modules/core.json"))).toEqual(
      STUB_MANIFEST_KEYS,
    );
    expect(Object.keys(await readJson("kit/modules/audit-logs.json"))).toEqual(
      STUB_MANIFEST_KEYS,
    );
  });

  it("writes requires [] for a real manifest that omits requires", async () => {
    await editJson("gato/modules/audit-logs.json", (json) => {
      delete json.requires;
    });
    await stateSync(dir);
    expect(await readJson("kit/modules/audit-logs.json")).toEqual({
      name: "audit-logs",
      version: "0.4.0",
      description: "Audit log fixture",
      requires: [],
    });
  });

  it("adds a stub for a new module in gato/modules", async () => {
    await writeFile(
      join(dir, "gato/modules/jobs.json"),
      JSON.stringify({
        name: "jobs",
        version: "0.3.0",
        description: "Jobs fixture",
        requires: ["core"],
        files: ["src/features/jobs/**"],
      }),
    );
    await stateSync(dir);
    expect(await stubModuleFiles()).toEqual([
      "audit-logs.json",
      "core.json",
      "jobs.json",
    ]);
    expect(await readJson("kit/modules/jobs.json")).toEqual({
      name: "jobs",
      version: "0.3.0",
      description: "Jobs fixture",
      requires: ["core"],
    });
  });

  it("reports changed true on the first run and false on the second", async () => {
    expect(await stateSync(dir)).toEqual({ changed: true });
    expect(await stateSync(dir)).toEqual({ changed: false });
  });

  it("leaves every file byte for byte the same on the second run", async () => {
    await stateSync(dir);
    const first = await snapshotDir(dir, []);
    await stateSync(dir);
    expect(await snapshotDir(dir, [])).toEqual(first);
  });

  it("fails on a manifest whose name differs from its file name and writes no stub", async () => {
    await editJson("gato/modules/audit-logs.json", (json) => {
      json.name = "other";
    });
    await expect(stateSync(dir)).rejects.toHaveProperty(
      "message",
      'gato/modules/audit-logs.json: name "other" does not match the file name',
    );
    expect(existsSync(join(dir, "kit"))).toBe(false);
  });
});

describe("stateSync on a gato/ checkout with stubs already present", () => {
  beforeEach(async () => {
    dir = await copyFixture("gato-source");
  });

  it("removes a stale kit/modules/legal.json whose module is gone", async () => {
    await writeFile(
      join(dir, "kit/modules/legal.json"),
      JSON.stringify({
        name: "legal",
        version: "0.1.0",
        description: "Legal",
        requires: [],
      }),
    );
    await stateSync(dir);
    expect(await stubModuleFiles()).toEqual(["audit-logs.json", "core.json"]);
  });

  it("reports changed true when the only change is a removed stale stub", async () => {
    await stateSync(dir);
    await writeFile(
      join(dir, "kit/modules/legal.json"),
      JSON.stringify({
        name: "legal",
        version: "0.1.0",
        description: "Legal",
        requires: [],
      }),
    );
    expect(await stateSync(dir)).toEqual({ changed: true });
    expect(await stubModuleFiles()).toEqual(["audit-logs.json", "core.json"]);
  });

  it("reports changed true when only a real manifest description changed and rewrites its stub", async () => {
    await stateSync(dir);
    await editJson("gato/modules/core.json", (json) => {
      json.description = "Core fixture, renamed";
    });
    expect(await stateSync(dir)).toEqual({ changed: true });
    expect(await readJson("kit/modules/core.json")).toEqual({
      ...CORE_STUB,
      description: "Core fixture, renamed",
    });
  });

  it("reports changed true when the only change is a stale stub kit/kit.json version", async () => {
    await stateSync(dir);
    await editJson("kit/kit.json", (json) => {
      json.version = "0.0.1";
    });
    expect(await stateSync(dir)).toEqual({ changed: true });
    expect(await readJson("kit/kit.json")).toEqual(STUB_CONFIG_2_0_0);
  });

  it("reports changed true when the only change is an edited stub kit/modules/core.json", async () => {
    await stateSync(dir);
    await editJson("kit/modules/core.json", (json) => {
      json.description = "Stale stub";
    });
    expect(await stateSync(dir)).toEqual({ changed: true });
    expect(await readJson("kit/modules/core.json")).toEqual(CORE_STUB);
  });

  it("keeps a non-JSON file in kit/modules byte for byte", async () => {
    await writeFile(join(dir, "kit/modules/README.md"), "Stubs only\n");
    await stateSync(dir);
    expect(await readFile(join(dir, "kit/modules/README.md"), "utf8")).toBe(
      "Stubs only\n",
    );
    expect(await stubModuleFiles()).toEqual([
      "README.md",
      "audit-logs.json",
      "core.json",
    ]);
  });

  it("rewrites a stub kit/kit.json with a stale version from gato/gato.json", async () => {
    await editJson("kit/kit.json", (json) => {
      json.version = "0.0.1";
    });
    await stateSync(dir);
    expect(await readJson("kit/kit.json")).toEqual(STUB_CONFIG_2_0_0);
  });

  it("rewrites a stub manifest with a stale description from gato/modules", async () => {
    await editJson("kit/modules/core.json", (json) => {
      json.description = "Stale stub";
    });
    await stateSync(dir);
    expect(await readJson("kit/modules/core.json")).toEqual(CORE_STUB);
  });

  it("drops extra keys from an existing stub manifest", async () => {
    await editJson("kit/modules/core.json", (json) => {
      json.files = ["src/**"];
    });
    await stateSync(dir);
    expect(await readJson("kit/modules/core.json")).toEqual(CORE_STUB);
  });

  it("keeps a file in kit/ outside kit/modules, such as kit/README.md", async () => {
    await writeFile(join(dir, "kit/README.md"), "Moved to gato/\n");
    await stateSync(dir);
    expect(await readFile(join(dir, "kit/README.md"), "utf8")).toBe(
      "Moved to gato/\n",
    );
  });

  it("keeps the error-only .wa/bin/wa.mjs byte for byte", async () => {
    const before = await readFile(join(dir, ".wa/bin/wa.mjs"), "utf8");
    await stateSync(dir);
    expect(await readFile(join(dir, ".wa/bin/wa.mjs"), "utf8")).toBe(before);
  });

  it("reads the real manifests, not the stubs, for the project state", async () => {
    await stateSync(dir);
    const state = JSON.parse(
      await readFile(join(dir, ".wa/kit.json"), "utf8"),
    ) as { modules: Record<string, { manifest: { files: string[] } }> };
    expect(state.modules["audit-logs"]?.manifest.files).toEqual([
      "src/features/audit-logs/**",
    ]);
  });
});

describe("stateSync on a kit/ checkout", () => {
  beforeEach(async () => {
    dir = await copyFixture("kit");
  });

  it("leaves the real kit/kit.json and kit/modules/*.json byte for byte the same", async () => {
    const before = await snapshotDir(join(dir, "kit"), []);
    await stateSync(dir);
    expect(await snapshotDir(join(dir, "kit"), [])).toEqual(before);
  });

  it("adds no file to kit/modules", async () => {
    await stateSync(dir);
    expect(await stubModuleFiles()).toEqual([
      "core.json",
      "demo.json",
      "needs-demo.json",
    ]);
  });

  it("writes the project state to .wa/kit.json as before, with the kit config values", async () => {
    expect(await stateSync(dir)).toEqual({ changed: true });
    const state = await readJson(".wa/kit.json");
    expect(Object.keys(state)).toEqual([
      "kitVersion",
      "kitRepo",
      "kitFormat",
      "project",
      "locales",
      "modules",
      "projectModules",
      "ejected",
    ]);
    expect(state.kitVersion).toBe("0.1.0");
    expect(state.kitRepo).toBe("https://github.com/webamigos/wa-kit.git");
    expect(state.kitFormat).toBe(2);
    expect(Object.keys(state.modules as object)).toEqual([
      "core",
      "demo",
      "needs-demo",
    ]);
    expect(await stateSync(dir)).toEqual({ changed: false });
  });
});

describe("stateSync on a directory that is not a GatoJS checkout", () => {
  it("fails with the not-a-checkout message and writes nothing", async () => {
    dir = await makeTempDir("gato-state-sync-empty-");
    await expect(stateSync(dir)).rejects.toHaveProperty(
      "message",
      `No gato/gato.json in ${dir}; this is not a GatoJS checkout`,
    );
    expect(await readdir(dir)).toEqual([]);
  });
});

describe("kitSync as a synonym of stateSync", () => {
  it("writes the compatibility stubs on a gato/ checkout", async () => {
    dir = await copyFixture("gato-source");
    await rm(join(dir, "kit"), { recursive: true });
    await mkdir(join(dir, "kit/modules"), { recursive: true });
    await writeFile(join(dir, "kit/modules/legal.json"), "{}");
    expect(await kitSync(dir)).toEqual({ changed: true });
    expect(await readJson("kit/kit.json")).toEqual(STUB_CONFIG_2_0_0);
    expect(await stubModuleFiles()).toEqual(["audit-logs.json", "core.json"]);
    expect(await kitSync(dir)).toEqual({ changed: false });
  });
});
