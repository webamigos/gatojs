import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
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

async function cli(
  args: string[],
  env: Record<string, string>,
): Promise<Outcome> {
  try {
    const { stdout, stderr } = await run("node", [bundle, ...args], {
      cwd: dir,
      env: { PATH: process.env["PATH"] ?? "", ...env },
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
  }
}

beforeAll(async () => {
  const outDir = await makeTempDir("gato-bin-env-bundle-");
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
  dir = await makeTempDir("gato-bin-env-project-");
  const legacy = JSON.parse(
    await readFile(
      join(here, "fixtures/migration-project-v1/.wa/kit.json"),
      "utf8",
    ),
  ) as Record<string, unknown>;
  const { kitVersion, kitRepo, kitFormat, ...rest } = legacy;
  await mkdir(join(dir, ".gato"), { recursive: true });
  await writeFile(
    join(dir, ".gato/state.json"),
    JSON.stringify({
      gatoVersion: kitVersion,
      gatoRepo: "/nonexistent/state-repo",
      gatoFormat: 13,
      ...rest,
    }),
  );
  void kitRepo;
  void kitFormat;
});

afterAll(async () => {
  await removeTempDirs();
});

describe("the source of a GatoJS checkout from the environment", () => {
  it(
    "GATO_SOURCE is used instead of the state repository",
    async () => {
      const outcome = await cli(["list"], {
        GATO_SOURCE: "/nonexistent/env-source",
      });
      expect(outcome.stdout).toContain("/nonexistent/env-source");
      expect(outcome.stdout).not.toContain("/nonexistent/state-repo");
    },
    TIMEOUT,
  );

  it.each([
    ["GATO_KIT_SOURCE", "/nonexistent/old-gato-kit"],
    ["WA_KIT_SOURCE", "/nonexistent/old-wa-kit"],
  ])(
    "%s is ignored and the gatoRepo of the state is used",
    async (variable, value) => {
      const outcome = await cli(["list"], { [variable]: value });
      expect(outcome.stdout).toContain("/nonexistent/state-repo");
      expect(outcome.stdout).not.toContain(value);
    },
    TIMEOUT,
  );

  it(
    "an invalid source is reported as an invalid GatoJS source",
    async () => {
      const outcome = await cli(["list"], { GATO_SOURCE: "-x" });
      expect(outcome.stdout).toContain(
        "Available: could not fetch GatoJS (Invalid GatoJS source: -x)",
      );
    },
    TIMEOUT,
  );
});
