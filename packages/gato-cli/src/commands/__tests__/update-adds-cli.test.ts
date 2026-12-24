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
const SET_STEP = "migrate: set gato-cli to ^0.42.0 in package.json";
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

function reportedFiles(): string[] {
  return lines().filter((line) =>
    /^ {2}(?:updated|merged|added|removed|conflict|needs decision) /.test(line),
  );
}

function authModule(dir: string): Promise<string> {
  return readFile(join(dir, "src/features/auth/module.ts"), "utf8");
}

function devDependenciesOfKit(
  devDependencies: Dependencies,
  dependencies: Dependencies = { zod: "^4.3.6" },
): (kitDir: string) => Promise<void> {
  return async (kitDir) => {
    const path = join(kitDir, "gato/modules/core.json");
    const manifest = JSON.parse(await readFile(path, "utf8")) as Record<
      string,
      unknown
    >;
    await writeFile(
      path,
      `${JSON.stringify({ ...manifest, dependencies, devDependencies }, null, 2)}\n`,
    );
  };
}

async function setup(input: {
  base: Dependencies;
  target: Dependencies;
  targetDependencies?: Dependencies;
  project?: (dir: string) => Promise<void>;
}): Promise<Setup> {
  const kitDir = await makeTaggedKit(async (dir) => {
    await devDependenciesOfKit(input.target, input.targetDependencies)(dir);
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

  it("reports a planned package.json once as merged and still updates the other files", async () => {
    const project = await setup({
      base: { "fast-check": "^4.0.0" },
      target: { "fast-check": "^4.11.1" },
    });
    expect(await runUpdate(project)).toEqual({ exitCode: 0 });
    expect(reportedFiles()).toEqual([
      "  updated        src/features/auth/module.ts",
      "  merged         package.json",
    ]);
    expect(await authModule(project.dir)).toBe("export const auth = 'kit';\n");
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

describe("update of a project that already has gato-cli", () => {
  function withEntry(
    before: string,
    entry: string,
  ): (dir: string) => Promise<void> {
    return (dir) =>
      editText(
        join(dir, "package.json"),
        `    "${before}"`,
        `    ${entry},\n    "${before}"`,
      );
  }

  function parsed(raw: string): {
    dependencies: Dependencies;
    devDependencies: Dependencies;
  } {
    return JSON.parse(raw) as {
      dependencies: Dependencies;
      devDependencies: Dependencies;
    };
  }

  const BASE = { "fast-check": "^4.0.0", husky: "^9.0.0" };

  it.each<[string, Dependencies, [string, string][]]>([
    [
      "bumps fast-check, the entry before it",
      { "fast-check": "^4.11.1", husky: "^9.0.0" },
      [
        ["fast-check", "^4.11.1"],
        ["gato-cli", "^0.42.0"],
        ["husky", "^9.0.0"],
      ],
    ],
    [
      "bumps husky, the entry after it",
      { "fast-check": "^4.0.0", husky: "^9.1.7" },
      [
        ["fast-check", "^4.0.0"],
        ["gato-cli", "^0.42.0"],
        ["husky", "^9.1.7"],
      ],
    ],
    [
      "bumps both neighbours",
      { "fast-check": "^4.11.1", husky: "^9.1.7" },
      [
        ["fast-check", "^4.11.1"],
        ["gato-cli", "^0.42.0"],
        ["husky", "^9.1.7"],
      ],
    ],
    [
      "removes the entry before it",
      { husky: "^9.0.0" },
      [
        ["gato-cli", "^0.42.0"],
        ["husky", "^9.0.0"],
      ],
    ],
  ])(
    "merges cleanly and keeps a current range when the target %s",
    async (_name, target, expected) => {
      const project = await setup({
        base: BASE,
        target,
        project: withEntry("husky", '"gato-cli": "^0.42.0"'),
      });
      expect(await runUpdate(project)).toEqual({ exitCode: 0 });
      const raw = await packageJson(project.dir);
      expect(raw).not.toContain(CONFLICT_MARKER);
      expect(Object.entries(parsed(raw).devDependencies)).toEqual(expected);
      expect(lines()).not.toContain(ADD_STEP);
      expect(lines()).not.toContain(SET_STEP);
      expect(lines()).not.toContain(INSTALL_LINE);
    },
  );

  it("merges cleanly when gato-cli is the last entry", async () => {
    const project = await setup({
      base: { "fast-check": "^4.0.0" },
      target: { "fast-check": "^4.11.1" },
      project: (dir) =>
        editText(
          join(dir, "package.json"),
          '"fast-check": "^4.0.0"',
          '"fast-check": "^4.0.0",\n    "gato-cli": "^0.42.0"',
        ),
    });
    expect(await runUpdate(project)).toEqual({ exitCode: 0 });
    expect(
      Object.entries(parsed(await packageJson(project.dir)).devDependencies),
    ).toEqual([
      ["fast-check", "^4.11.1"],
      ["gato-cli", "^0.42.0"],
    ]);
  });

  it.each(["^0.20.0", "*"])(
    "merges cleanly and moves %s to the running version",
    async (range) => {
      const project = await setup({
        base: BASE,
        target: { "fast-check": "^4.11.1", husky: "^9.1.7" },
        project: withEntry("husky", `"gato-cli": "${range}"`),
      });
      expect(await runUpdate(project)).toEqual({ exitCode: 0 });
      expect(
        Object.entries(parsed(await packageJson(project.dir)).devDependencies),
      ).toEqual([
        ["fast-check", "^4.11.1"],
        ["gato-cli", "^0.42.0"],
        ["husky", "^9.1.7"],
      ]);
      expect(lines().filter((line) => line === SET_STEP)).toEqual([SET_STEP]);
      expect(lines()).not.toContain(ADD_STEP);
      expect(lines()).toContain(INSTALL_LINE);
    },
  );

  it.each([
    "file:../gato-cli-0.20.0.tgz",
    "git+https://github.com/webamigos/gatojs.git#v0.20.0",
    "workspace:*",
  ])("merges cleanly and leaves %s as it is", async (value) => {
    const project = await setup({
      base: BASE,
      target: { "fast-check": "^4.11.1", husky: "^9.0.0" },
      project: withEntry("husky", `"gato-cli": "${value}"`),
    });
    expect(await runUpdate(project)).toEqual({ exitCode: 0 });
    expect(
      Object.entries(parsed(await packageJson(project.dir)).devDependencies),
    ).toEqual([
      ["fast-check", "^4.11.1"],
      ["gato-cli", value],
      ["husky", "^9.0.0"],
    ]);
    expect(lines()).not.toContain(INSTALL_LINE);
  });

  it("leaves an entry in dependencies there and adds no second one", async () => {
    const project = await setup({
      base: BASE,
      target: { "fast-check": "^4.11.1", husky: "^9.0.0" },
      project: withEntry("zod", '"gato-cli": "^0.20.0"'),
    });
    expect(await runUpdate(project)).toEqual({ exitCode: 0 });
    const pkg = parsed(await packageJson(project.dir));
    expect(pkg.dependencies).toEqual({
      "gato-cli": "^0.20.0",
      zod: "^4.3.6",
    });
    expect(pkg.devDependencies).toEqual({
      "fast-check": "^4.11.1",
      husky: "^9.0.0",
    });
  });

  it.each(["^0.20.0", "file:../gato-cli-0.20.0.tgz"])(
    "merges cleanly and keeps %s in dependencies when the target bumps zod next to it",
    async (value) => {
      const project = await setup({
        base: BASE,
        target: BASE,
        targetDependencies: { zod: "^4.4.0" },
        project: withEntry("zod", `"gato-cli": "${value}"`),
      });
      expect(await runUpdate(project)).toEqual({ exitCode: 0 });
      const raw = await packageJson(project.dir);
      expect(raw).not.toContain(CONFLICT_MARKER);
      const pkg = parsed(raw);
      expect(Object.entries(pkg.dependencies)).toEqual([
        ["gato-cli", value],
        ["zod", "^4.4.0"],
      ]);
      expect(pkg.devDependencies).toEqual({
        "fast-check": "^4.0.0",
        husky: "^9.0.0",
      });
      expect(lines()).not.toContain(ADD_STEP);
      expect(lines()).not.toContain(INSTALL_LINE);
    },
  );

  it("still updates the other files after the second merge of package.json", async () => {
    const project = await setup({
      base: BASE,
      target: { "fast-check": "^4.11.1", husky: "^9.0.0" },
      project: withEntry("husky", '"gato-cli": "^0.42.0"'),
    });
    expect(await runUpdate(project)).toEqual({ exitCode: 0 });
    expect(reportedFiles()).toEqual([
      "  updated        src/features/auth/module.ts",
      "  merged         package.json",
    ]);
    expect(await authModule(project.dir)).toBe("export const auth = 'kit';\n");
  });

  it("leaves package.json alone when the project already made the target's bump", async () => {
    const project = await setup({
      base: BASE,
      target: { "fast-check": "^4.11.1", husky: "^9.0.0" },
      project: async (dir) => {
        await withEntry("husky", '"gato-cli": "^0.42.0"')(dir);
        await editText(
          join(dir, "package.json"),
          '"fast-check": "^4.0.0"',
          '"fast-check": "^4.11.1"',
        );
      },
    });
    const before = await packageJson(project.dir);
    expect(await runUpdate(project)).toEqual({ exitCode: 0 });
    expect(await packageJson(project.dir)).toBe(before);
    expect(reportedFiles()).toEqual([
      "  updated        src/features/auth/module.ts",
    ]);
  });

  it.each([
    ["no other file conflicts", "", 0],
    ["another file conflicts", "export const auth = 'project';\n", 1],
  ])(
    "keeps an inline array of a cleanly merged package.json when %s",
    async (_name, auth, exitCode) => {
      const project = await setup({
        base: BASE,
        target: BASE,
        targetDependencies: { zod: "^4.4.0" },
        project: async (dir) => {
          await withEntry("husky", '"gato-cli": "^0.42.0"')(dir);
          await editText(
            join(dir, "package.json"),
            '  "private": true,',
            '  "private": true,\n  "files": ["dist", "docs"],',
          );
          if (auth !== "") {
            await writeFile(join(dir, "src/features/auth/module.ts"), auth);
          }
        },
      });
      const before = await packageJson(project.dir);
      expect(await runUpdate(project)).toEqual({ exitCode });
      const raw = await packageJson(project.dir);
      expect(raw).toContain('\n  "files": ["dist", "docs"],\n');
      expect(raw).toBe(before.replace('"zod": "^4.3.6"', '"zod": "^4.4.0"'));
    },
  );

  it("shows no conflict on a dry run", async () => {
    const project = await setup({
      base: BASE,
      target: { "fast-check": "^4.11.1", husky: "^9.0.0" },
      project: withEntry("husky", '"gato-cli": "^0.42.0"'),
    });
    expect(await runUpdate(project, true)).toEqual({ exitCode: 0 });
    expect(lines()).toContain("  merged         package.json");
    expect(lines().filter((line) => line.startsWith("  conflict"))).toEqual([]);
  });

  it("does not touch package.json when the target leaves it alone", async () => {
    const before =
      '{\n\t"name": "app",\n\t"devDependencies": {\n\t\t"husky": "^9.0.0",\n\t\t"gato-cli": "^0.42.0"\n\t}\n}';
    const project = await setup({
      base: BASE,
      target: BASE,
      project: (dir) => writeFile(join(dir, "package.json"), before),
    });
    expect(await runUpdate(project)).toEqual({ exitCode: 0 });
    expect(await packageJson(project.dir)).toBe(before);
    expect(lines().filter((line) => line.endsWith("package.json"))).toEqual([]);
  });

  it.each([
    ["devDependencies", "husky", "^0.42.0"],
    ["devDependencies", "husky", "file:../gato-cli-0.20.0.tgz"],
    ["dependencies", "zod", "^0.20.0"],
  ])(
    "keeps the entry of %s before %s as %s when another line conflicts",
    async (_section, before, value) => {
      const project = await setup({
        base: { ...BASE, vitest: "^4.0.0", yaml: "^2.0.0" },
        target: {
          "fast-check": "^4.11.1",
          husky: "^9.0.0",
          vitest: "^4.0.0",
          yaml: "^2.1.0",
        },
        project: async (dir) => {
          await withEntry(before, `"gato-cli": "${value}"`)(dir);
          await editText(
            join(dir, "package.json"),
            '"yaml": "^2.0.0"',
            '"yaml": "^9.0.0"',
          );
        },
      });
      expect(await runUpdate(project)).toEqual({ exitCode: 1 });
      const raw = await packageJson(project.dir);
      expect(raw).toContain(CONFLICT_MARKER);
      expect(raw).toContain('"yaml": "^9.0.0"');
      expect(raw).toContain('"yaml": "^2.1.0"');
      expect(raw.split(`"gato-cli": "${value}"`)).toHaveLength(2);
      expect(lines()).toContain(RESOLVE_LINE);
    },
  );
});
