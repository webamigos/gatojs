import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { bundleCli } from "./bundle-cli.js";
import { makeKitRepo, makeTempDir, removeTempDirs } from "./helpers.js";
import { runProcess, type Outcome } from "./run-process.js";

// WHY: the test bundles src/bin.ts once with esbuild and runs gato create with node; a loaded runner needs more than 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let bundle: string;
let kit: string;
let cwd: string;

function gatoCreate(extra: string[]): Promise<Outcome> {
  return runProcess(
    "node",
    [
      bundle,
      "create",
      "frontend",
      "--yes",
      "--no-install",
      "--no-git",
      "--source",
      kit,
      ...extra,
    ],
    { cwd },
  );
}

async function json(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(join(cwd, "frontend", path), "utf8"));
}

beforeAll(async () => {
  bundle = join(await makeTempDir("gato-bin-create-name-bundle-"), "gato.mjs");
  await bundleCli({
    outfile: bundle,
    distribution: "npm",
    version: "0.0.0-test",
  });
  kit = await makeKitRepo("source");
});

beforeEach(async () => {
  cwd = await makeTempDir("gato-bin-create-name-");
});

afterAll(removeTempDirs);

describe("the bundled gato create command: --name", () => {
  it("--name acme-portal names the project in the folder frontend", async () => {
    const outcome = await gatoCreate(["--name", "acme-portal"]);
    expect(outcome.stderr).toBe("");
    expect(outcome.code).toBe(0);
    expect((await json("package.json")).name).toBe("acme-portal");
    expect((await json(".gato/state.json")).project).toEqual({
      name: "Acme Portal",
      slug: "acme-portal",
    });
  });

  it("--name Bad_Name exits 1 with the rule and writes nothing", async () => {
    const outcome = await gatoCreate(["--name", "Bad_Name"]);
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain(
      'Project name "Bad_Name": use lowercase letters, digits and hyphens, start with a letter, 2–50 characters',
    );
    expect(existsSync(join(cwd, "frontend"))).toBe(false);
  });

  it("without --name the folder names the project", async () => {
    const outcome = await gatoCreate([]);
    expect(outcome.code).toBe(0);
    expect((await json("package.json")).name).toBe("frontend");
  });
});
