import { cp, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { bundleCli } from "./bundle-cli.js";
import { makeTempDir, removeTempDirs } from "./helpers.js";
import { runProcess, type Outcome } from "./run-process.js";

// WHY: the test bundles src/bin.ts once with esbuild and runs it with node; bundling needs more than 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const MINIMAL_PROJECT = join(
  dirname(fileURLToPath(import.meta.url)),
  "../generate/__tests__/fixtures/minimal",
);

const CI_SOURCE =
  "on:\n  push:\n    branches: [main]\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm ci\n";

let bundle: string;

beforeAll(async () => {
  bundle = join(
    await makeTempDir("gato-subfolder-command-bundle-"),
    "gato.mjs",
  );
  await bundleCli({
    outfile: bundle,
    distribution: "bundle",
    version: "0.52.0",
  });
});

afterAll(removeTempDirs);

function cli(args: string[], cwd: string): Promise<Outcome> {
  return runProcess("node", [bundle, ...args], { cwd });
}

async function projectInFrontend(withGit: boolean): Promise<string> {
  const repo = await makeTempDir("gato-subfolder-command-");
  const project = join(repo, "frontend");
  await cp(MINIMAL_PROJECT, project, { recursive: true });
  await mkdir(join(project, ".github/workflows"), { recursive: true });
  await writeFile(join(project, ".github/workflows/ci.yml"), CI_SOURCE);
  if (withGit) {
    expect((await runProcess("git", ["init", "-q"], { cwd: repo })).code).toBe(
      0,
    );
  }
  return project;
}

describe("the subfolder command of the bundled CLI", () => {
  it("records repositoryPath in frontend/ and exits 0", async () => {
    const project = await projectInFrontend(true);
    const outcome = await cli(["subfolder"], join(project, "src"));
    expect(outcome.code, outcome.stderr).toBe(0);
    expect(
      outcome.stdout.startsWith(
        'Recorded repositoryPath "frontend" in .gato/state.json.\n',
      ),
    ).toBe(true);
    const state = JSON.parse(
      await readFile(join(project, ".gato/state.json"), "utf8"),
    ) as { repositoryPath?: string };
    expect(state.repositoryPath).toBe("frontend");
  });

  it("exits 1 outside a git repository and names the project folder", async () => {
    const project = await projectInFrontend(false);
    const outcome = await cli(["subfolder"], project);
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toBe(
      `No git repository around ${await realpath(project)}. Run git init in the repository root first.\n`,
    );
  });

  it("makes generate exit 1 for a repositoryPath that leaves the repository", async () => {
    const project = await projectInFrontend(true);
    const statePath = join(project, ".gato/state.json");
    const state = JSON.parse(await readFile(statePath, "utf8")) as object;
    await writeFile(
      statePath,
      JSON.stringify({ ...state, repositoryPath: "../x" }),
    );
    const outcome = await cli(["generate"], project);
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain("repositoryPath");
  });
});
