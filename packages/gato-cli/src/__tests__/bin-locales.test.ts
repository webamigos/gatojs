import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  AUTH_EN,
  STATE_PATH,
  makeLocaleProject,
  removeLocaleProjects,
} from "../locales/__tests__/locale-project.js";
import { makeTempDir, removeTempDirs } from "./helpers.js";

// WHY: the test bundles src/bin.ts once with esbuild and runs it with node; a loaded runner needs more than 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));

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

beforeAll(async () => {
  const outDir = await makeTempDir("gato-bin-locales-bundle-");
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
});

beforeEach(async () => {
  dir = await makeLocaleProject();
});

afterEach(async () => {
  await removeLocaleProjects();
});

afterAll(async () => {
  await removeTempDirs();
});

describe("the bundled gato locales command", () => {
  it("locales EN exits 1 with the canonical form on stderr and keeps the state", async () => {
    const before = await readFile(join(dir, STATE_PATH), "utf8");

    const outcome = await cli(["locales", "EN"]);

    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toBe('invalid locale "EN": use "en"\n');
    expect(await readFile(join(dir, STATE_PATH), "utf8")).toBe(before);
  });

  it("locales de --default fr exits 1 naming the locales", async () => {
    const outcome = await cli(["locales", "de", "--default", "fr"]);

    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toBe('default locale "fr" is not in locales: de\n');
  });

  it("locales de,en --default de exits 0, prints the created files and writes the copies", async () => {
    const outcome = await cli(["locales", "de,en", "--default", "de"]);

    expect(outcome.code).toBe(0);
    expect(outcome.stdout.split("\n")).toContain(
      "created src/app/messages/de.json: translate the whole file",
    );
    expect(
      await readFile(join(dir, "src/features/auth/i18n/de.json"), "utf8"),
    ).toBe(AUTH_EN);
    const state = JSON.parse(await readFile(join(dir, STATE_PATH), "utf8")) as {
      locales: unknown;
      defaultLocale: unknown;
    };
    expect([state.locales, state.defaultLocale]).toEqual([["de", "en"], "de"]);
  });

  it("locales without arguments exits 0 and prints the list", async () => {
    const outcome = await cli(["locales"]);

    expect(outcome.code).toBe(0);
    expect(outcome.stdout.split("\n")).toEqual(
      expect.arrayContaining([
        "locales: pl, en (default pl)",
        "shipped by GatoJS: en, pl",
      ]),
    );
  });

  it("locales fill pl exits 0 with the shipped message", async () => {
    const outcome = await cli(["locales", "fill", "pl"]);

    expect(outcome).toEqual({
      code: 0,
      stdout: "pl is shipped by GatoJS: nothing to fill\n",
      stderr: "",
    });
  });

  it("locales --default without a value exits 1", async () => {
    const outcome = await cli(["locales", "de", "--default"]);

    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toBe("Option --default needs a value\n");
  });

  it("locales fill without a code exits 1 and writes nothing", async () => {
    const before = await readFile(join(dir, STATE_PATH), "utf8");

    const outcome = await cli(["locales", "fill"]);

    expect(outcome.code).toBe(1);
    expect(await readFile(join(dir, STATE_PATH), "utf8")).toBe(before);
  });
});
