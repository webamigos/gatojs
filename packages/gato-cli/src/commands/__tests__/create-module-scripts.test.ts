import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  makeKitRepo,
  makeTempDir,
  removeTempDirs,
} from "../../__tests__/helpers.js";
import type { Runner } from "../../process/runner.js";
import { add } from "../add.js";
import { create } from "../create.js";
import type { CreateOptions } from "../create.js";

// WHY: each test builds a git repo and assembles a project through several subprocesses.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const git = promisify(execFile);

let source: string;
let tmp: string;

async function writeSourceJson(path: string, value: unknown): Promise<void> {
  await writeFile(join(source, path), `${JSON.stringify(value, null, 2)}\n`);
}

async function readSourceJson(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(join(source, path), "utf8"));
}

beforeEach(async () => {
  source = await makeKitRepo("source");
  tmp = await makeTempDir("gato-create-scripts-");
  const rootPackage = await readSourceJson("package.json");
  await writeSourceJson("package.json", {
    ...rootPackage,
    scripts: {
      dev: "next dev",
      "demo:run": "tsx demo.ts",
      "demo:check": "tsx check.ts",
      "keep:me": "echo keep",
    },
  });
  const demo = await readSourceJson("gato/modules/demo.json");
  await writeSourceJson("gato/modules/demo.json", {
    ...demo,
    scripts: { "demo:run": "tsx demo.ts", "demo:check": "tsx check.ts" },
  });
  await writeSourceJson("gato/modules/other.json", {
    name: "other",
    version: "0.1.0",
    description: "Other fixture",
    files: ["src/features/other/**"],
    scripts: { "demo:run": "tsx demo.ts" },
  });
  await git("git", ["-C", source, "add", "-A"]);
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
    defaultLocale: null,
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

async function createdScripts(): Promise<Record<string, string>> {
  const raw = await readFile(join(tmp, "acme-shop", "package.json"), "utf8");
  return JSON.parse(raw).scripts;
}

describe("create: scripts of modules that are not installed", () => {
  it("drops the scripts of uninstalled modules and keeps the rest", async () => {
    await create(opts());
    expect(await createdScripts()).toEqual({
      dev: "next dev",
      "keep:me": "echo keep",
    });
  });

  it("keeps the scripts of an installed module with the manifest command", async () => {
    await create(opts({ modules: ["demo"] }));
    expect(await createdScripts()).toEqual({
      dev: "next dev",
      "demo:run": "tsx demo.ts",
      "demo:check": "tsx check.ts",
      "keep:me": "echo keep",
    });
  });

  it("keeps a script shared with an installed module and drops the other one's", async () => {
    await create(opts({ modules: ["other"] }));
    expect(await createdScripts()).toEqual({
      dev: "next dev",
      "demo:run": "tsx demo.ts",
      "keep:me": "echo keep",
    });
  });

  it("add restores the scripts of the added module on a project created without it", async () => {
    await create(opts());
    await add({
      projectDir: join(tmp, "acme-shop"),
      modules: ["demo"],
      kitDir: source,
      install: false,
      runner: vi.fn<Runner>(async () => {}),
      log: () => {},
    });
    expect(await createdScripts()).toEqual({
      dev: "next dev",
      "keep:me": "echo keep",
      "demo:run": "tsx demo.ts",
      "demo:check": "tsx check.ts",
    });
  });
});
