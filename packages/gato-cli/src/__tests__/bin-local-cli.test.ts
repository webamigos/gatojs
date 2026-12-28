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
import { commitAll } from "./migration-fixture.js";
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
    version: "0.42.0",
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

  it("doctor --files says nothing about gato-cli when package.json has conflict markers", async () => {
    await writeState(dir, state({}));
    await put(
      "package.json",
      '{\n  "devDependencies": {\n<<<<<<< project\n    "yaml": "^9.0.0"\n=======\n    "yaml": "^2.1.0"\n>>>>>>> v0.2.0\n  }\n}\n',
    );
    const outcome = await cli(["doctor", "--files"]);
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toContain("GatoJS files: no changes");
    expect(outcome.stdout + outcome.stderr).not.toContain("gato-cli");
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
    expect(await devDependencies()).toEqual({ "gato-cli": "^0.42.0" });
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
    expect(await devDependencies()).toEqual({ "gato-cli": "^0.42.0" });
    expect(warnings(outcome)).toEqual([NOT_INSTALLED]);
  });
});

describe("the bundled CLI: update to a GatoJS version with a newer CLI", () => {
  async function kitWithNewerCli(): Promise<string> {
    return makeTaggedKit(async (kitDir) => {
      await bundleCli({
        outfile: join(kitDir, ".gato/bin/gato.mjs"),
        distribution: "bundle",
        version: "0.43.0",
      });
      await mkdir(join(kitDir, "packages/gato-cli"), { recursive: true });
      await writeFile(
        join(kitDir, "packages/gato-cli/package.json"),
        '{ "name": "gato-cli", "version": "0.43.0" }\n',
      );
    });
  }

  it.each([
    ["it hands over to the target bundle", false],
    ["it updates by itself with --from-source", true],
  ])("asks for the newer gato-cli when %s", async (_name, byItself) => {
    const kitDir = await kitWithNewerCli();
    dir = await createProjectFromTag(kitDir, "app", []);
    const outcome = await cli([
      "update",
      "0.2.0",
      ...(byItself ? ["--from-source", kitDir] : []),
      "--source",
      kitDir,
      "--no-install",
    ]);
    expect(outcome.code, outcome.stderr).toBe(0);
    const packageJson = JSON.parse(
      await readFile(join(dir, "package.json"), "utf8"),
    ) as { devDependencies: Record<string, string> };
    expect(packageJson.devDependencies).toEqual({ "gato-cli": "^0.43.0" });
    expect(outputLines(outcome)).toContain(
      "Run npm install: package.json now asks for gato-cli ^0.43.0 and package-lock.json does not yet",
    );
  });
});

describe("the bundled CLI: update that merges package.json", () => {
  const RESOLVE_LINE =
    "Resolve the conflicts, then run: npm run gato -- generate && npm install";

  function kitWith(devDependencies: Record<string, string>) {
    return async (kitDir: string): Promise<void> => {
      const path = join(kitDir, "gato/modules/core.json");
      const manifest = JSON.parse(await readFile(path, "utf8")) as Record<
        string,
        unknown
      >;
      await writeFile(
        path,
        JSON.stringify({ ...manifest, devDependencies }, null, 2),
      );
      await cp(bundle, join(kitDir, ".gato/bin/gato.mjs"));
    };
  }

  function update(kitDir: string): Promise<Outcome> {
    return cli(["update", "0.2.0", "--source", kitDir, "--no-install"]);
  }

  it("adds gato-cli next to a bumped fast-check and exits 0", async () => {
    const kitDir = await makeTaggedKit(
      kitWith({ "fast-check": "^4.11.1", vitest: "^4.0.0" }),
      kitWith({ "fast-check": "^4.0.0", vitest: "^4.0.0" }),
    );
    dir = await createProjectFromTag(kitDir, "app", []);
    const outcome = await update(kitDir);
    expect(outcome.code, outcome.stdout + outcome.stderr).toBe(0);
    const raw = await readFile(join(dir, "package.json"), "utf8");
    expect(
      Object.entries(
        (JSON.parse(raw) as { devDependencies: Record<string, string> })
          .devDependencies,
      ),
    ).toEqual([
      ["fast-check", "^4.11.1"],
      ["gato-cli", "^0.42.0"],
      ["vitest", "^4.0.0"],
    ]);
  });

  it("names only the conflict when package.json has one", async () => {
    const kitDir = await makeTaggedKit(
      kitWith({ yaml: "^2.1.0" }),
      kitWith({ yaml: "^2.0.0" }),
    );
    dir = await createProjectFromTag(kitDir, "app", []);
    const path = join(dir, "package.json");
    const text = await readFile(path, "utf8");
    await writeFile(path, text.replace("^2.0.0", "^9.0.0"));
    await commitAll(dir, "project");
    const outcome = await update(kitDir);
    expect(outcome.code).toBe(1);
    expect(outputLines(outcome)).toContain(RESOLVE_LINE);
    expect(await readFile(path, "utf8")).toContain("<<<<<<<");
    expect(outcome.stdout + outcome.stderr).not.toContain("gato-cli");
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
