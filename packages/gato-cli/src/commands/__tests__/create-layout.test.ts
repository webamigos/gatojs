import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  makeKitRepo,
  makeTempDir,
  removeTempDirs,
} from "../../__tests__/helpers.js";
import type { Runner } from "../../process/runner.js";
import { create } from "../create.js";
import type { CreateOptions } from "../create.js";

// WHY: each test builds a git repo and assembles a project through several subprocesses.
vi.setConfig({ testTimeout: 30_000 });

const git = promisify(execFile);

const GATO_STATE_KEYS = [
  "gatoVersion",
  "gatoRepo",
  "gatoFormat",
  "project",
  "locales",
  "modules",
  "projectModules",
  "ejected",
];

const LEGACY_STATE_KEYS = [
  "kitVersion",
  "kitRepo",
  "kitFormat",
  "project",
  "locales",
  "modules",
  "projectModules",
  "ejected",
];

const BUNDLE = ".gato/bin/gato.mjs";

let source: string;
let tmp: string;

beforeEach(async () => {
  source = await makeKitRepo("gato-source");
  tmp = await makeTempDir("gato-create-layout-");
});

afterEach(async () => {
  await removeTempDirs();
});

function opts(overrides: Partial<CreateOptions> = {}): CreateOptions {
  return {
    target: join(tmp, "acme-shop"),
    kitDir: source,
    modules: [],
    locales: null,
    title: null,
    adminEmail: null,
    yes: true,
    setup: false,
    install: false,
    git: false,
    cliSource: null,
    cliDependency: null,
    runner: vi.fn<Runner>(async () => {}),
    prompter: {
      ask: async (_question, fallback) => fallback,
      confirm: async (_question, fallback) => fallback,
      select: async () => [],
    },
    log: () => {},
    ...overrides,
  };
}

async function addBundleFile(): Promise<void> {
  await mkdir(join(source, ".gato/bin"), { recursive: true });
  await writeFile(join(source, BUNDLE), "export {};\n");
}

async function listInManifest(module: string): Promise<void> {
  const path = join(source, `gato/modules/${module}.json`);
  const manifest = JSON.parse(await readFile(path, "utf8")) as {
    files: string[];
  };
  manifest.files.push(BUNDLE);
  await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`);
}

async function stage(): Promise<void> {
  await git("git", ["-C", source, "add", "-A"]);
}

async function readProjectJson(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(
    await readFile(join(tmp, "acme-shop", path), "utf8"),
  ) as Record<string, unknown>;
}

function inProject(path: string): string {
  return join(tmp, "acme-shop", path);
}

describe("create chooses the project layout from the source's core manifest", () => {
  it("writes .gato/state.json with gatoVersion first when core lists .gato/bin/gato.mjs", async () => {
    await addBundleFile();
    await listInManifest("core");
    await stage();
    await create(opts());
    const state = await readProjectJson(".gato/state.json");
    expect(Object.keys(state)).toEqual(GATO_STATE_KEYS);
    expect(state.gatoVersion).toBe("2.0.0");
    expect(state.gatoRepo).toBe("https://github.com/webamigos/gatojs.git");
    expect(state.gatoFormat).toBe(13);
    expect(existsSync(inProject(".wa/kit.json"))).toBe(false);
  });

  it("copies .gato/bin/gato.mjs when core lists it", async () => {
    await addBundleFile();
    await listInManifest("core");
    await stage();
    await create(opts());
    expect(await readFile(inProject(BUNDLE), "utf8")).toBe("export {};\n");
  });

  it("writes .wa/kit.json as today when core does not list .gato/bin/gato.mjs", async () => {
    await create(opts());
    const state = await readProjectJson(".wa/kit.json");
    expect(Object.keys(state)).toEqual(LEGACY_STATE_KEYS);
    expect(state.kitVersion).toBe("2.0.0");
    expect(existsSync(inProject(".gato/state.json"))).toBe(false);
  });

  it("writes .wa/kit.json when only another module lists .gato/bin/gato.mjs", async () => {
    await addBundleFile();
    await listInManifest("audit-logs");
    await stage();
    await create(opts({ modules: ["audit-logs"] }));
    expect(existsSync(inProject(".wa/kit.json"))).toBe(true);
    expect(existsSync(inProject(".gato/state.json"))).toBe(false);
  });

  it("writes .wa/kit.json when the source has .gato/bin/gato.mjs but core does not list it", async () => {
    await addBundleFile();
    await stage();
    await create(opts());
    expect(existsSync(inProject(".wa/kit.json"))).toBe(true);
    expect(existsSync(inProject(".gato/state.json"))).toBe(false);
  });

  it("assembles a gato layout project from a source whose region files carry gato: markers", async () => {
    await addBundleFile();
    await listInManifest("core");
    for (const file of [".env.example", "docker-compose.yml"]) {
      const content = await readFile(join(source, file), "utf8");
      await writeFile(join(source, file), content.replaceAll("wa:", "gato:"));
    }
    await stage();
    await create(opts());
    expect(await readFile(inProject("docker-compose.yml"), "utf8")).toBe(
      "name: acme-shop\nservices:\n  # gato:services:start\n  # gato:services:end\n",
    );
    expect((await readProjectJson(".gato/state.json")).gatoVersion).toBe(
      "2.0.0",
    );
  });
});
