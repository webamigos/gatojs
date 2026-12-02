import { execFile } from "node:child_process";
import { cp, readdir, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { makeTempDir, removeTempDirs } from "./helpers.js";

// WHY: tests spawn git or build projects through subprocesses; on a loaded runner that passes the default 5 s,
// so this file raises its own limit instead of the global one.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));

// WHY: the test bundles src/bin.ts once with esbuild and runs it with node; a loaded runner needs more than 5 s.
const TIMEOUT = 60_000;

let bundle: string;
let dir: string;

type Outcome = { code: number; stdout: string; stderr: string };

async function cli(args: string[]): Promise<Outcome> {
  try {
    const { stdout, stderr } = await run("node", [bundle, ...args], {
      cwd: dir,
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
  }
}

async function readJson(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(join(dir, path), "utf8")) as Record<
    string,
    unknown
  >;
}

beforeAll(async () => {
  const outDir = await makeTempDir("gato-bin-bundle-");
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
      __CLI_DISTRIBUTION__: JSON.stringify("npm"),
      __CLI_VERSION__: JSON.stringify("0.0.0-test"),
    },
    logLevel: "silent",
  });
}, TIMEOUT);

beforeEach(async () => {
  dir = join(await makeTempDir("gato-bin-source-"), "checkout");
  await cp(join(here, "fixtures/gato-source"), dir, { recursive: true });
  await rm(join(dir, "kit"), { recursive: true });
});

afterAll(async () => {
  await removeTempDirs();
});

describe("the bundled CLI on a gato/ checkout", () => {
  it.each([[["state", "sync"]]])(
    "%j exits 0 and writes the compatibility stubs",
    async (argv) => {
      const outcome = await cli(argv);
      expect(outcome.code).toBe(0);
      expect((await readJson("kit/kit.json")).version).toBe("2.0.0");
      expect((await readJson("kit/kit.json")).kitFormat).toBe(13);
      expect((await readdir(join(dir, "kit/modules"))).sort()).toEqual([
        "audit-logs.json",
        "core.json",
      ]);
    },
    TIMEOUT,
  );

  it(
    "state sync prints No changes on the second run",
    async () => {
      expect((await cli(["state", "sync"])).code).toBe(0);
      expect(await cli(["state", "sync"])).toEqual({
        code: 0,
        stdout: "No changes\n",
        stderr: "",
      });
    },
    TIMEOUT,
  );

  it(
    "kit sync exits 1 as an unknown command and writes nothing",
    async () => {
      const outcome = await cli(["kit", "sync"]);
      expect(outcome.code).toBe(1);
      expect(outcome.stdout).toBe("");
      expect(outcome.stderr.startsWith("Unknown command: kit\n\n")).toBe(true);
      await expect(readFile(join(dir, "kit/kit.json"), "utf8")).rejects.toThrow(
        /ENOENT/,
      );
    },
    TIMEOUT,
  );

  it(
    "help lists state sync and not kit sync",
    async () => {
      const outcome = await cli(["help"]);
      expect(outcome.code).toBe(0);
      expect(outcome.stdout).toContain("  gato state sync\n");
      expect(outcome.stdout).not.toContain("kit sync");
    },
    TIMEOUT,
  );

  it(
    "state without sync exits 1 with the unknown command message",
    async () => {
      const outcome = await cli(["state"]);
      expect(outcome.code).toBe(1);
      expect(outcome.stderr.startsWith("Unknown command: state\n\n")).toBe(
        true,
      );
    },
    TIMEOUT,
  );
});
