import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  projectWithAuthFiles,
  readServerRegistry,
} from "./auth-plugins-kit.js";
import { IGNORE, makeTempDir, removeTempDirs, snapshotDir } from "./helpers.js";

// WHY: the test bundles src/bin.ts once with esbuild and runs it with node; a loaded runner needs more than 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));

let bundle: string;

async function cliGenerate(cwd: string) {
  try {
    const { stdout, stderr } = await run("node", [bundle, "generate"], { cwd });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
  }
}

beforeAll(async () => {
  bundle = join(await makeTempDir("gato-bin-auth-plugins-"), "gato.mjs");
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

describe("the bundled CLI generates the auth plugins of a module", () => {
  it("exits with 1, names the file and changes nothing when auth.ts exports both names", async () => {
    const dir = await projectWithAuthFiles({
      mcp: "export const authPlugin = {};\nexport const authPlugins = [];\n",
    });
    const before = await snapshotDir(dir, IGNORE);

    expect(await cliGenerate(dir)).toEqual({
      code: 1,
      stdout: "",
      stderr:
        "src/features/mcp/auth.ts exports both authPlugin and authPlugins\n",
    });

    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
  });

  it("exits with 0 and spreads the array when auth.ts exports authPlugins", async () => {
    const dir = await projectWithAuthFiles({
      mcp: "export const authPlugins = [];\n",
    });

    expect((await cliGenerate(dir)).code).toBe(0);

    expect((await readServerRegistry(dir)).split("\n")).toContain(
      'export const authPlugins = enabledEntries([...mcpAuthPlugins.map((value) => ({ module: "mcp", value }))], gatoConfig);',
    );
  });
});
