import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  prepareSplitProject,
  removeTempDirs,
} from "../../__tests__/helpers.js";
import { update } from "../update.js";

// WHY: every test builds git repos through several subprocesses (about 1 s idle); on a loaded runner that
// passes the default 5 s, so this file raises its own limit instead of the global one.
vi.setConfig({ testTimeout: 30_000 });

const ADVICE =
  "Run npm run test:all once: it also runs the tests of GatoJS and can take 20 minutes";
const AUTH_MODULE = "src/features/auth/module.ts";

type Scripts = Record<string, string>;
type Setup = Awaited<ReturnType<typeof prepareSplitProject>>;

afterEach(async () => {
  await removeTempDirs();
});

async function editScripts(
  dir: string,
  edit: (scripts: Scripts) => Scripts,
): Promise<void> {
  const path = join(dir, "package.json");
  const json = JSON.parse(await readFile(path, "utf8")) as { scripts: Scripts };
  json.scripts = edit(json.scripts);
  await writeFile(path, `${JSON.stringify(json, null, 2)}\n`);
}

const addTestAll = (dir: string) =>
  editScripts(dir, (scripts) => ({ ...scripts, "test:all": "vitest run" }));

const dropTestAll = (dir: string) =>
  editScripts(dir, (scripts) =>
    Object.fromEntries(
      Object.entries(scripts).filter(([name]) => name !== "test:all"),
    ),
  );

const changeAuthModule = (kitDir: string) =>
  writeFile(join(kitDir, AUTH_MODULE), 'export default { key: "auth2" };\n');

async function run(
  setup: Setup,
  overrides: { dryRun?: boolean; version?: string } = {},
): Promise<{ exitCode: 0 | 1; lines: string[] }> {
  const lines: string[] = [];
  const { exitCode } = await update({
    projectDir: setup.dir,
    version: overrides.version ?? "0.2.0",
    baseKitDir: setup.baseKitDir,
    targetKitDir: setup.targetKitDir,
    dryRun: overrides.dryRun ?? false,
    install: false,
    runner: async () => {},
    log: (line) => lines.push(line),
  });
  return { exitCode, lines };
}

async function scriptsOf(dir: string): Promise<Scripts> {
  return (
    JSON.parse(await readFile(join(dir, "package.json"), "utf8")) as {
      scripts: Scripts;
    }
  ).scripts;
}

describe("update: advice to run every test once", () => {
  it("is printed once when the update brings the test:all script", async () => {
    const setup = await prepareSplitProject({ extra: addTestAll });

    const { exitCode, lines } = await run(setup);

    expect(exitCode).toBe(0);
    expect((await scriptsOf(setup.dir))["test:all"]).toBe("vitest run");
    expect(lines.filter((line) => line === ADVICE)).toHaveLength(1);
  });

  it("is printed when the project had the script before the update", async () => {
    const setup = await prepareSplitProject({
      base: addTestAll,
      extra: changeAuthModule,
    });

    const { exitCode, lines } = await run(setup);

    expect(exitCode).toBe(0);
    expect(lines.filter((line) => line === ADVICE)).toHaveLength(1);
  });

  it("is not printed when neither side has the script", async () => {
    const setup = await prepareSplitProject({ extra: changeAuthModule });

    const { exitCode, lines } = await run(setup);

    expect(exitCode).toBe(0);
    expect(lines.join("\n")).not.toContain("test:all");
  });

  it("is not printed when the project removed the script that GatoJS has", async () => {
    const setup = await prepareSplitProject({
      base: addTestAll,
      extra: changeAuthModule,
      project: dropTestAll,
    });

    const { exitCode, lines } = await run(setup);

    expect(exitCode).toBe(0);
    expect(await scriptsOf(setup.dir)).not.toHaveProperty("test:all");
    expect(lines.join("\n")).not.toContain("test:all");
  });

  it("is not printed when the update ends with a conflict", async () => {
    const setup = await prepareSplitProject({
      base: addTestAll,
      extra: changeAuthModule,
      project: (dir) =>
        writeFile(join(dir, AUTH_MODULE), 'export default { key: "own" };\n'),
    });

    const { exitCode, lines } = await run(setup);

    expect(exitCode).toBe(1);
    expect(lines).toContain("  conflict       src/features/auth/module.ts");
    expect(lines.join("\n")).not.toContain("test:all");
  });

  it("is not printed by a dry run", async () => {
    const setup = await prepareSplitProject({
      base: addTestAll,
      extra: changeAuthModule,
    });

    const { exitCode, lines } = await run(setup, { dryRun: true });

    expect(exitCode).toBe(0);
    expect(lines.join("\n")).not.toContain("test:all");
  });

  it("is not printed when the project already has that version", async () => {
    const setup = await prepareSplitProject({
      base: addTestAll,
      extra: changeAuthModule,
    });

    const { lines } = await run(setup, { version: "0.1.0" });

    expect(lines).toEqual(["Project is already on GatoJS 0.1.0"]);
  });
});

describe("update: the same script twice after the merge", () => {
  const SHARED: Scripts = {
    dev: "next dev",
    build: "next build",
    start: "next start",
    lint: "eslint .",
    typecheck: "tsc --noEmit",
    format: "prettier --write .",
    clean: "rimraf .next",
    seed: "tsx scripts/seed.ts",
  };
  const shared = (dir: string) => editScripts(dir, () => SHARED);
  const scriptFirst = (name: string, command: string) => (dir: string) =>
    editScripts(dir, (scripts) => ({ [name]: command, ...scripts }));
  const scriptLast = (name: string, command: string) => (dir: string) =>
    editScripts(dir, (scripts) => ({ ...scripts, [name]: command }));

  it.each([
    [
      "the line of the project comes first",
      scriptFirst("test:all", "own"),
      scriptLast("test:all", "vitest run"),
      ["own", "vitest run"],
    ],
    [
      "the line of GatoJS comes first",
      scriptLast("test:all", "own"),
      scriptFirst("test:all", "vitest run"),
      ["vitest run", "own"],
    ],
    [
      "both lines have the same command",
      scriptLast("test:all", "vitest run"),
      scriptFirst("test:all", "vitest run"),
      ["vitest run", "vitest run"],
    ],
  ])(
    "is a conflict when %s, and both lines stay",
    async (_name, project, extra, commands) => {
      const setup = await prepareSplitProject({ base: shared, extra, project });

      const { exitCode, lines } = await run(setup);

      const text = await readFile(join(setup.dir, "package.json"), "utf8");
      expect(
        [...text.matchAll(/"test:all": "([^"]*)"/g)].map(
          ([, command]) => command,
        ),
      ).toEqual(commands);
      expect(
        lines.filter(
          (line) =>
            line === 'package.json has two "test:all" scripts: keep one',
        ),
      ).toHaveLength(1);
      expect(exitCode).toBe(1);
      expect(lines).not.toContain(ADVICE);
    },
  );

  it("names another script than test:all, and does not give the advice", async () => {
    const setup = await prepareSplitProject({
      base: async (dir) => {
        await shared(dir);
        await addTestAll(dir);
      },
      extra: scriptFirst("check", "gato check"),
      project: scriptLast("check", "own check"),
    });

    const { exitCode, lines } = await run(setup);

    expect(lines).toContain('package.json has two "check" scripts: keep one');
    expect(exitCode).toBe(1);
    expect(lines).not.toContain(ADVICE);
  });

  it("is not reported for equal names in different objects or inside a command", async () => {
    const setup = await prepareSplitProject({
      base: shared,
      extra: scriptLast("test:all", "vitest run"),
      project: async (dir) => {
        const path = join(dir, "package.json");
        const json = JSON.parse(await readFile(path, "utf8")) as {
          scripts: Scripts;
        };
        await writeFile(
          path,
          `${JSON.stringify(
            {
              overrides: {
                lint: "1.0.0",
                "test:all": "1.0.0",
                nested: { lint: "2.0.0", scripts: { lint: "3.0.0" } },
                other: { lint: "2.0.0", scripts: { lint: "3.0.0" } },
              },
              ...json,
              scripts: {
                say: 'echo { "lint": "x", "test:all": "y" }',
                ...json.scripts,
              },
            },
            null,
            2,
          )}\n`,
        );
      },
    });

    const { exitCode, lines } = await run(setup);

    expect((await scriptsOf(setup.dir))["test:all"]).toBe("vitest run");
    expect(lines.join("\n")).not.toContain("keep one");
    expect(exitCode).toBe(0);
    expect(lines.filter((line) => line === ADVICE)).toHaveLength(1);
  });
});
