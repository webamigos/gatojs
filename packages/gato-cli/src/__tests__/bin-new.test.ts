import { execFile } from "node:child_process";
import { cp } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  makeFixtureProject,
  writeProjectFile,
} from "../scaffold/__tests__/fixture-project.js";
import { makeTempDir, removeTempDirs, snapshotDir } from "./helpers.js";

// WHY: the test bundles src/bin.ts once with esbuild and runs it with node; a loaded runner needs more than 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));

let bundle: string;

type Outcome = { code: number; stdout: string; stderr: string };

async function cli(args: string[], cwd: string): Promise<Outcome> {
  try {
    const { stdout, stderr } = await run("node", [bundle, ...args], { cwd });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
  }
}

beforeAll(async () => {
  const outDir = await makeTempDir("gato-bin-new-bundle-");
  bundle = join(outDir, "gato.mjs");
  await build({
    entryPoints: [join(here, "../bin.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    outfile: bundle,
    banner: {
      js: [
        'import { createRequire } from "node:module";',
        "const require = createRequire(import.meta.url);",
      ].join("\n"),
    },
    define: {
      __CLI_DISTRIBUTION__: JSON.stringify("bundle"),
      __CLI_VERSION__: JSON.stringify("0.0.0-test"),
    },
    logLevel: "silent",
  });
});

afterAll(async () => {
  await removeTempDirs();
});

describe("the bundled CLI runs new", () => {
  it("asks what to create when no kind is given", async () => {
    const projectDir = await makeFixtureProject();
    const outcome = await cli(["new"], projectDir);
    expect(outcome.code).toBe(1);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr.startsWith("Specify what to create: ")).toBe(true);
  });

  it("refuses an unknown kind and changes nothing", async () => {
    const projectDir = await makeFixtureProject();
    const before = await snapshotDir(projectDir, []);
    const outcome = await cli(["new", "widget"], projectDir);
    expect(outcome.code).toBe(1);
    expect(outcome.stderr.startsWith("Unknown kind: widget. Kinds: ")).toBe(
      true,
    );
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("refuses in the GatoJS repository before looking at the kind", async () => {
    const projectDir = await makeFixtureProject();
    const repoDir = await makeTempDir("gato-bin-repo-");
    await cp(projectDir, repoDir, { recursive: true });
    await writeProjectFile(
      repoDir,
      "gato/gato.json",
      '{ "version": "0.119.0" }\n',
    );
    const before = await snapshotDir(repoDir, []);
    const outcome = await cli(["new", "feature", "x"], repoDir);
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain(
      "gato new creates project features; in the GatoJS repository write a GatoJS module by hand: https://docs.gatojs.com/contributing/new-module",
    );
    expect(await snapshotDir(repoDir, [])).toEqual(before);
  });

  it("help lists the new command", async () => {
    const projectDir = await makeFixtureProject();
    const outcome = await cli(["help"], projectDir);
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toContain(
      "  npx --yes gato-cli@latest new <kind> <args> [--dry-run] [--json] [--no-generate]\n",
    );
  });
});
