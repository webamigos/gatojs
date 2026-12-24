import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { makeFixtureProject } from "../scaffold/__tests__/fixture-project.js";
import { bundleCli } from "./bundle-cli.js";
import { makeTempDir, removeTempDirs } from "./helpers.js";
import { runProcess } from "./run-process.js";

// WHY: the test bundles src/bin.ts once with esbuild and runs it with node; a loaded runner needs more than 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let bundle: string;
let dir: string;

async function put(relative: string): Promise<void> {
  await mkdir(dirname(join(dir, relative)), { recursive: true });
  await writeFile(join(dir, relative), "file\n");
}

function firstLine(text: string): string | undefined {
  return text.split("\n")[0];
}

beforeAll(async () => {
  bundle = join(await makeTempDir("gato-bin-runnable-bundle-"), "gato.mjs");
  await bundleCli({
    outfile: bundle,
    distribution: "bundle",
    version: "0.0.0-test",
  });
});

beforeEach(async () => {
  dir = await makeTempDir("gato-bin-runnable-");
});

afterAll(removeTempDirs);

const BIN = "node_modules/.bin/gato";
const BUNDLE = ".gato/bin/gato.mjs";

const PLACES: [string, string[], string][] = [
  [
    "a clone without node_modules",
    [BUNDLE],
    "Usage: npm run gato -- <command> [options]",
  ],
  [
    "an installed project",
    [BUNDLE, BIN],
    "Usage: npx gato <command> [options]",
  ],
  ["a project with the bin only", [BIN], "Usage: npx gato <command> [options]"],
  ["an empty directory", [], "Usage: npx gato-cli@latest <command> [options]"],
];

describe("the bundled CLI names a command that runs where it is", () => {
  it.each(PLACES)("help in %s", async (_name, files, usageLine) => {
    for (const file of files) await put(file);
    const outcome = await runProcess("node", [bundle, "help"], { cwd: dir });
    expect(outcome.code).toBe(0);
    expect(outcome.stderr).toBe("");
    expect(firstLine(outcome.stdout)).toBe(usageLine);
  });

  it.each(PLACES)(
    "an unknown command on stderr in %s",
    async (_name, files, usageLine) => {
      for (const file of files) await put(file);
      const outcome = await runProcess("node", [bundle, "nope"], { cwd: dir });
      expect(outcome.code).toBe(1);
      expect(outcome.stdout).toBe("");
      expect(outcome.stderr.split("\n").slice(0, 3)).toEqual([
        "Unknown command: nope",
        "",
        usageLine,
      ]);
    },
  );

  it("create stays npx gato-cli@latest in a clone without node_modules", async () => {
    await put(BUNDLE);
    const outcome = await runProcess("node", [bundle, "help"], { cwd: dir });
    expect(outcome.stdout).toContain("\n  npx gato-cli@latest create <dir> ");
  });
});

describe.each([
  ["without node_modules", [BUNDLE], "npm run gato --"],
  ["with the bin", [BUNDLE, BIN], "npx gato"],
])("messages of commands in a project %s", (_name, files, command) => {
  beforeEach(async () => {
    dir = await makeFixtureProject();
    for (const file of files) await put(file);
  });

  it("eject of a generated file names generate on stderr", async () => {
    const outcome = await runProcess(
      "node",
      [bundle, "eject", "src/modules.generated.ts", "--reason", "x"],
      { cwd: dir },
    );
    expect(outcome).toEqual({
      code: 1,
      stdout: "",
      stderr: `src/modules.generated.ts is generated; change the manifest or module files and run ${command} generate\n`,
    });
  });

  it("new model for an unknown feature names new feature on stderr", async () => {
    const outcome = await runProcess(
      "node",
      [bundle, "new", "model", "nope", "Note"],
      { cwd: dir },
    );
    expect(outcome).toEqual({
      code: 1,
      stdout: "",
      stderr: `Nothing was written:\n- Feature nope is not a project feature; run: ${command} new feature nope\n`,
    });
  });

  it("doctor --files names eject in the revert and keep lines", async () => {
    const changed = "src/features/dashboard/module.ts";
    await put(changed);
    const outcome = await runProcess("node", [bundle, "doctor", "--files"], {
      cwd: dir,
    });
    expect(outcome.code).toBe(1);
    const lines = outcome.stdout.split("\n");
    expect(lines).toContain(
      `    revert: ${command} eject --undo ${changed} (or git checkout HEAD -- ${changed})`,
    );
    expect(lines).toContain(
      `    keep the change: ${command} eject ${changed} --reason "<why>"`,
    );
  });
});
