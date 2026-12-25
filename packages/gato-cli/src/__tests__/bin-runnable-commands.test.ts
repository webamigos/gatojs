import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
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
import {
  createProjectFromTag,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
  writeKitModule,
} from "./helpers.js";
import { runProcess } from "./run-process.js";

const exec = promisify(execFile);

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
  [
    "an empty directory",
    [],
    "Usage: npx --yes gato-cli@latest <command> [options]",
  ],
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

  it("a successful new feature names new model on stdout", async () => {
    const outcome = await runProcess(
      "node",
      [bundle, "new", "feature", "invoices", "--no-generate"],
      { cwd: dir },
    );
    expect(outcome.code, outcome.stderr).toBe(0);
    expect(outcome.stdout).toContain(`${command} new model invoices <Name>`);
    expect(outcome.stdout.replaceAll(command, "")).not.toContain("npx gato");
  });

  it("a successful eject names update on stdout", async () => {
    const outcome = await runProcess(
      "node",
      [
        bundle,
        "eject",
        "src/features/dashboard/module.ts",
        "--reason",
        "custom",
      ],
      { cwd: dir },
    );
    expect(outcome).toEqual({
      code: 0,
      stdout: `Ejected src/features/dashboard/module.ts; ${command} update will merge it instead of replacing it\n`,
      stderr: "",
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

describe.each([
  ["without node_modules", [BUNDLE], "npm run gato --"],
  ["with the bin", [BUNDLE, BIN], "npx gato"],
])("a successful update of a project %s", (_name, files, command) => {
  async function addMailModule(kitDir: string): Promise<void> {
    await writeKitModule(kitDir, {
      name: "mail-x",
      version: "0.1.0",
      files: { "src/features/mail-x/index.ts": "export const mailX = true;\n" },
    });
    const path = join(kitDir, "gato/modules/mail-x.json");
    const manifest = JSON.parse(await readFile(path, "utf8")) as Record<
      string,
      unknown
    >;
    manifest.env = [{ name: "MAILX_API_KEY", example: "" }];
    await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`);
  }

  it("names add for a variable that moved to a module on stdout", async () => {
    const kitDir = await makeTaggedKit(addMailModule);
    dir = await createProjectFromTag(kitDir, "app", []);
    await writeFile(join(dir, ".git/info/exclude"), ".env\nnode_modules\n");
    await writeFile(join(dir, ".env"), "MAILX_API_KEY=secret\n");
    for (const file of files) await put(file);
    await exec("git", ["-C", dir, "add", "-A"]);
    await exec("git", [
      "-C",
      dir,
      "commit",
      "-q",
      "--no-verify",
      "--allow-empty",
      "-m",
      "bundle",
    ]);
    const outcome = await runProcess(
      "node",
      [
        bundle,
        "update",
        "0.2.0",
        "--from-source",
        kitDir,
        "--source",
        kitDir,
        "--no-install",
      ],
      { cwd: dir },
    );
    expect(outcome.code, outcome.stderr).toBe(0);
    expect(outcome.stdout.split("\n")).toContain(
      `MAILX_API_KEY is now read by module mail-x, which is not installed: run ${command} add mail-x`,
    );
  });
});
