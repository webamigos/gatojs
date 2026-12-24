import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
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
import type { GatoState } from "../manifest/schema.js";
import { writeState } from "../manifest/state.js";
import { bundleCli } from "./bundle-cli.js";
import {
  createProjectFromTag,
  makeKitRepo,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
} from "./helpers.js";
import { runProcess, type Outcome } from "./run-process.js";

// WHY: the test bundles src/bin.ts once with esbuild and runs it with node; a loaded runner needs more than 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const NOT_DECLARED =
  "gato-cli is not in package.json, so npx can download a stranger's package named gato. Run: npm install -D gato-cli@latest";
const NOT_INSTALLED =
  "node_modules/.bin/gato is missing, so npx can download a stranger's package named gato. Run: npm install";

let bundle: string;
let dir: string;

function state(files: Record<string, string>): GatoState {
  return {
    kitVersion: "0.1.0",
    kitRepo: "https://github.com/webamigos/gatojs.git",
    kitFormat: 13,
    project: { name: "App", slug: "app" },
    locales: ["en"],
    defaultLocale: "en",
    modules: {
      core: {
        version: "0.1.0",
        manifest: {
          name: "core",
          version: "0.1.0",
          description: "Core",
          requires: [],
          files: ["src/**"],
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
        },
        files,
      },
    },
    projectModules: {},
    ejected: {},
  };
}

async function put(relative: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, relative)), { recursive: true });
  await writeFile(join(dir, relative), content);
}

function cli(args: string[]): Promise<Outcome> {
  return runProcess("node", [bundle, ...args], { cwd: dir });
}

function outputLines(outcome: Outcome): string[] {
  return outcome.stdout.split("\n");
}

beforeAll(async () => {
  bundle = join(await makeTempDir("gato-bin-local-cli-bundle-"), "gato.mjs");
  await bundleCli({
    outfile: bundle,
    distribution: "bundle",
    version: "0.0.0-test",
  });
});

beforeEach(async () => {
  dir = await makeTempDir("gato-bin-local-cli-");
});

afterAll(removeTempDirs);

describe("the bundled CLI: doctor in a project without gato-cli", () => {
  it.each([
    ["with the bundle", true],
    ["without the bundle", false],
  ])(
    "doctor --files %s prints the unchanged warning and exits 0",
    async (_name, withBundle) => {
      await writeState(dir, state({}));
      await put("package.json", '{ "devDependencies": {} }\n');
      if (withBundle) await put(".gato/bin/gato.mjs", "bundle\n");
      const outcome = await cli(["doctor", "--files"]);
      expect(outcome.code).toBe(0);
      expect(outcome.stdout).toContain("GatoJS files: no changes");
      expect(outputLines(outcome)).toContain(NOT_DECLARED);
    },
  );

  it("doctor --files keeps exit code 1 for a changed file", async () => {
    await writeState(dir, state({ "src/a.ts": "0".repeat(64) }));
    await put("src/a.ts", "y");
    await put("package.json", '{ "devDependencies": {} }\n');
    const outcome = await cli(["doctor", "--files"]);
    expect(outcome.code).toBe(1);
    expect(outputLines(outcome)).toContain(NOT_DECLARED);
  });

  it("doctor --agents prints the warning too", async () => {
    await put("package.json", '{ "devDependencies": {} }\n');
    expect(outputLines(await cli(["doctor", "--agents"]))).toContain(
      NOT_DECLARED,
    );
  });

  it("doctor --files names npm install when gato-cli is declared but not installed", async () => {
    await writeState(dir, state({}));
    await put("package.json", '{ "devDependencies": { "gato-cli": "*" } }\n');
    const outcome = await cli(["doctor", "--files"]);
    expect(outcome.code).toBe(0);
    expect(outputLines(outcome)).toContain(NOT_INSTALLED);
  });
});

describe("the bundled CLI: update in a project without gato-cli", () => {
  async function taggedKit(): Promise<string> {
    return makeTaggedKit(async (kitDir) => {
      await cp(bundle, join(kitDir, ".gato/bin/gato.mjs"));
    });
  }

  function warnings(outcome: Outcome): string[] {
    return outputLines(outcome).filter((line) =>
      [NOT_DECLARED, NOT_INSTALLED].includes(line),
    );
  }

  async function devDependencies(): Promise<Record<string, string>> {
    const packageJson = JSON.parse(
      await readFile(join(dir, "package.json"), "utf8"),
    ) as { devDependencies: Record<string, string> };
    return packageJson.devDependencies;
  }

  it("adds gato-cli and asks once to install it when it hands over to the target bundle", async () => {
    const kitDir = await taggedKit();
    dir = await createProjectFromTag(kitDir, "app", []);
    const outcome = await cli([
      "update",
      "0.2.0",
      "--source",
      kitDir,
      "--no-install",
    ]);
    expect(outcome.code, outcome.stderr).toBe(0);
    expect(await devDependencies()).toEqual({ "gato-cli": "*" });
    expect(warnings(outcome)).toEqual([NOT_INSTALLED]);
  });

  it("adds gato-cli and asks once to install it when it updates by itself with --from-source", async () => {
    const kitDir = await taggedKit();
    dir = await createProjectFromTag(kitDir, "app", []);
    const outcome = await cli([
      "update",
      "0.2.0",
      "--from-source",
      kitDir,
      "--source",
      kitDir,
      "--no-install",
    ]);
    expect(outcome.code, outcome.stderr).toBe(0);
    expect(await devDependencies()).toEqual({ "gato-cli": "*" });
    expect(warnings(outcome)).toEqual([NOT_INSTALLED]);
  });
});

describe("the bundled CLI: create", () => {
  it("the bundle writes gato-cli with any version into devDependencies", async () => {
    const outcome = await cli([
      "create",
      "app",
      "--yes",
      "--no-install",
      "--no-git",
      "--source",
      await makeKitRepo("source"),
    ]);
    expect(outcome.code, outcome.stderr).toBe(0);
    const packageJson = JSON.parse(
      await readFile(join(dir, "app/package.json"), "utf8"),
    ) as { devDependencies: Record<string, string> };
    expect(packageJson.devDependencies["gato-cli"]).toBe("*");
  });
});
