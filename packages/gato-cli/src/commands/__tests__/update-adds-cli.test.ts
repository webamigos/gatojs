import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createProjectFromTag,
  makeTaggedKit,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import {
  checkoutVersion,
  commitAll,
} from "../../__tests__/migration-fixture.js";
import type { Runner } from "../../process/runner.js";
import { update } from "../update.js";

// WHY: every test builds git repositories through several subprocesses and runs a full update;
// on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const ADD_STEP = "migrate: add gato-cli to package.json";
const INSTALL_LINE =
  "Run npm install: package.json now asks for gato-cli ^0.42.0 and package-lock.json does not yet";
const RESOLVE_LINE =
  "Resolve the conflicts, then run: npm run gato -- generate && npm install";
const CONFLICT_MARKER = "<<<<<<<";

type Dependencies = Record<string, string>;
type Setup = { dir: string; base: string; target: string };

let log: ReturnType<typeof vi.fn<(line: string) => void>>;
const runner: Runner = async () => {};

beforeEach(() => {
  log = vi.fn<(line: string) => void>();
});

afterAll(removeTempDirs);

function lines(): string[] {
  return log.mock.calls.map(([line]) => line);
}

function devDependenciesOfKit(
  devDependencies: Dependencies,
): (kitDir: string) => Promise<void> {
  return async (kitDir) => {
    const path = join(kitDir, "gato/modules/core.json");
    const manifest = JSON.parse(await readFile(path, "utf8")) as Record<
      string,
      unknown
    >;
    await writeFile(
      path,
      `${JSON.stringify({ ...manifest, devDependencies }, null, 2)}\n`,
    );
  };
}

async function setup(input: {
  base: Dependencies;
  target: Dependencies;
  project?: (dir: string) => Promise<void>;
}): Promise<Setup> {
  const kitDir = await makeTaggedKit(async (dir) => {
    await devDependenciesOfKit(input.target)(dir);
    await writeFile(
      join(dir, "src/features/auth/module.ts"),
      "export const auth = 'kit';\n",
    );
  }, devDependenciesOfKit(input.base));
  const dir = await createProjectFromTag(kitDir, "app", []);
  if (input.project) {
    await input.project(dir);
    await commitAll(dir, "project");
  }
  return {
    dir,
    base: await checkoutVersion(kitDir, "0.1.0"),
    target: await checkoutVersion(kitDir, "0.2.0"),
  };
}

function runUpdate(project: Setup, dryRun = false) {
  return update({
    projectDir: project.dir,
    version: "0.2.0",
    baseKitDir: project.base,
    targetKitDir: project.target,
    dryRun,
    install: false,
    cliVersion: "0.42.0",
    runner,
    log,
  });
}

function packageJson(dir: string): Promise<string> {
  return readFile(join(dir, "package.json"), "utf8");
}

async function editText(path: string, from: string, to: string): Promise<void> {
  const text = await readFile(path, "utf8");
  expect(text).toContain(from);
  await writeFile(path, text.replace(from, to));
}

describe("update adds gato-cli after the merge of package.json", () => {
  it.each<[string, Dependencies, Dependencies, [string, string][]]>([
    [
      "bumps fast-check, the entry before it",
      { "@types/node": "^22", "fast-check": "^4.0.0", vitest: "^4.0.0" },
      { "@types/node": "^22", "fast-check": "^4.11.1", vitest: "^4.0.0" },
      [
        ["@types/node", "^22"],
        ["fast-check", "^4.11.1"],
        ["gato-cli", "^0.42.0"],
        ["vitest", "^4.0.0"],
      ],
    ],
    [
      "bumps husky, the entry after it",
      { "fast-check": "^4.0.0", husky: "^9.0.0", vitest: "^4.0.0" },
      { "fast-check": "^4.0.0", husky: "^9.1.7", vitest: "^4.0.0" },
      [
        ["fast-check", "^4.0.0"],
        ["gato-cli", "^0.42.0"],
        ["husky", "^9.1.7"],
        ["vitest", "^4.0.0"],
      ],
    ],
    [
      "adds an entry at the same place",
      { "@types/node": "^22", vitest: "^4.0.0" },
      { "@types/node": "^22", "fast-check": "^4.11.1", vitest: "^4.0.0" },
      [
        ["@types/node", "^22"],
        ["fast-check", "^4.11.1"],
        ["gato-cli", "^0.42.0"],
        ["vitest", "^4.0.0"],
      ],
    ],
    [
      "adds the first devDependency",
      {},
      { "fast-check": "^4.11.1" },
      [
        ["fast-check", "^4.11.1"],
        ["gato-cli", "^0.42.0"],
      ],
    ],
    [
      "bumps the last entry, which has no trailing comma",
      { "fast-check": "^4.0.0" },
      { "fast-check": "^4.11.1" },
      [
        ["fast-check", "^4.11.1"],
        ["gato-cli", "^0.42.0"],
      ],
    ],
  ])(
    "merges cleanly when the target %s",
    async (_name, base, target, expected) => {
      const project = await setup({ base, target });
      expect(await runUpdate(project)).toEqual({ exitCode: 0 });
      const raw = await packageJson(project.dir);
      expect(raw).not.toContain(CONFLICT_MARKER);
      expect(
        Object.entries(
          (JSON.parse(raw) as { devDependencies: Dependencies })
            .devDependencies,
        ),
      ).toEqual(expected);
      expect(lines()).toContain(ADD_STEP);
      expect(lines()).toContain(INSTALL_LINE);
      expect(lines()).not.toContain(RESOLVE_LINE);
    },
  );

  it("keeps the project's own entries around the merged ones", async () => {
    const project = await setup({
      base: { "fast-check": "^4.0.0", vitest: "^4.0.0", yaml: "^2.0.0" },
      target: { "fast-check": "^4.11.1", vitest: "^4.0.0", yaml: "^2.0.0" },
      project: (dir) =>
        editText(
          join(dir, "package.json"),
          '"yaml": "^2.0.0"',
          '"yaml": "^2.0.0",\n    "zx": "^8.0.0"',
        ),
    });
    expect(await runUpdate(project)).toEqual({ exitCode: 0 });
    expect(
      Object.entries(
        (
          JSON.parse(await packageJson(project.dir)) as {
            devDependencies: Dependencies;
          }
        ).devDependencies,
      ),
    ).toEqual([
      ["fast-check", "^4.11.1"],
      ["gato-cli", "^0.42.0"],
      ["vitest", "^4.0.0"],
      ["yaml", "^2.0.0"],
      ["zx", "^8.0.0"],
    ]);
  });

  it("names the entry on a dry run without a conflict and writes nothing", async () => {
    const project = await setup({
      base: { "fast-check": "^4.0.0" },
      target: { "fast-check": "^4.11.1" },
    });
    const before = await snapshotDir(project.dir, [".git"]);
    expect(await runUpdate(project, true)).toEqual({ exitCode: 0 });
    expect(lines().filter((line) => line === ADD_STEP)).toEqual([ADD_STEP]);
    expect(lines().filter((line) => line.startsWith("  conflict"))).toEqual([]);
    expect(await snapshotDir(project.dir, [".git"])).toEqual(before);
  });

  it("reports package.json as merged when only the entry changes it", async () => {
    const project = await setup({
      base: { vitest: "^4.0.0" },
      target: { vitest: "^4.0.0" },
    });
    expect(await runUpdate(project)).toEqual({ exitCode: 0 });
    expect(lines()).toContain("  merged         package.json");
  });

  it("adds the entry when another file has the conflict", async () => {
    const project = await setup({
      base: { "fast-check": "^4.0.0" },
      target: { "fast-check": "^4.11.1" },
      project: (dir) =>
        writeFile(
          join(dir, "src/features/auth/module.ts"),
          "export const auth = 'project';\n",
        ),
    });
    expect(await runUpdate(project)).toEqual({ exitCode: 1 });
    expect(
      (
        JSON.parse(await packageJson(project.dir)) as {
          devDependencies: Dependencies;
        }
      ).devDependencies,
    ).toEqual({ "fast-check": "^4.11.1", "gato-cli": "^0.42.0" });
    expect(lines()).toContain(RESOLVE_LINE);
    expect(lines()).toContain(INSTALL_LINE);
  });
});

describe("update when package.json itself has a conflict", () => {
  async function conflicted(): Promise<Setup> {
    return setup({
      base: { yaml: "^2.0.0" },
      target: { yaml: "^2.1.0" },
      project: (dir) =>
        editText(
          join(dir, "package.json"),
          '"yaml": "^2.0.0"',
          '"yaml": "^9.0.0"',
        ),
    });
  }

  it("leaves gato-cli out of the file with the markers", async () => {
    const project = await conflicted();
    expect(await runUpdate(project)).toEqual({ exitCode: 1 });
    const raw = await packageJson(project.dir);
    expect(raw).toContain(CONFLICT_MARKER);
    expect(raw).toContain('"yaml": "^9.0.0"');
    expect(raw).toContain('"yaml": "^2.1.0"');
    expect(raw).not.toContain("gato-cli");
  });

  it.each([false, true])(
    "says nothing about gato-cli with dryRun %s",
    async (dryRun) => {
      const project = await conflicted();
      await runUpdate(project, dryRun);
      expect(lines().some((line) => line.startsWith("  conflict"))).toBe(true);
      expect(lines().filter((line) => line.includes("gato-cli"))).toEqual([]);
      expect(lines().includes(RESOLVE_LINE)).toBe(!dryRun);
    },
  );
});

describe("update keeps the formatting of package.json when it adds gato-cli", () => {
  it.each([
    [
      "4 spaces",
      '{\n    "name": "app",\n    "private": true,\n    "devDependencies": {\n        "vitest": "^4.0.0"\n    }\n}\n',
      '{\n    "name": "app",\n    "private": true,\n    "devDependencies": {\n        "gato-cli": "^0.42.0",\n        "vitest": "^4.0.0"\n    }\n}\n',
    ],
    [
      "tabs",
      '{\n\t"name": "app",\n\t"private": true,\n\t"devDependencies": {\n\t\t"vitest": "^4.0.0"\n\t}\n}\n',
      '{\n\t"name": "app",\n\t"private": true,\n\t"devDependencies": {\n\t\t"gato-cli": "^0.42.0",\n\t\t"vitest": "^4.0.0"\n\t}\n}\n',
    ],
    [
      "2 spaces and no final newline",
      '{\n  "name": "app",\n  "private": true,\n  "devDependencies": {\n    "vitest": "^4.0.0"\n  }\n}',
      '{\n  "name": "app",\n  "private": true,\n  "devDependencies": {\n    "gato-cli": "^0.42.0",\n    "vitest": "^4.0.0"\n  }\n}',
    ],
  ])("with %s", async (_name, before, after) => {
    const project = await setup({
      base: { vitest: "^4.0.0" },
      target: { vitest: "^4.0.0" },
      project: (dir) => writeFile(join(dir, "package.json"), before),
    });
    expect(await runUpdate(project)).toEqual({ exitCode: 0 });
    expect(await packageJson(project.dir)).toBe(after);
  });
});
