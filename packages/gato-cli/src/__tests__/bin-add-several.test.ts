import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bundleCli } from "./bundle-cli.js";
import {
  createProject,
  IGNORE,
  makeKitRepo,
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "./helpers.js";
import { runProcess, type Outcome } from "./run-process.js";

// WHY: the test bundles src/bin.ts once with esbuild and runs it with node; a loaded runner needs more than 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let bundle: string;
let kit: string;

function gatoAdd(dir: string, args: string[]): Promise<Outcome> {
  return runProcess(
    "node",
    [bundle, "add", ...args, "--source", kit, "--no-install"],
    { cwd: dir },
  );
}

beforeAll(async () => {
  bundle = join(await makeTempDir("gato-add-several-"), "gato.mjs");
  await bundleCli({ outfile: bundle, distribution: "npm", version: "0.42.0" });
  kit = await makeKitRepo("source");
});

afterAll(removeTempDirs);

describe("gato add with several modules on the command line", () => {
  it("adds both and names both in the migrate line", async () => {
    const dir = await createProject("app", []);

    const outcome = await gatoAdd(dir, ["needs-demo", "demo"]);

    expect(outcome.code, outcome.stderr).toBe(0);
    expect(outcome.stdout).toContain(
      "npx prisma migrate dev --name add-needs-demo-demo\n",
    );
    expect(await snapshotDir(dir, IGNORE)).toMatchObject({
      "src/features/demo/module.ts": expect.any(String),
      "src/features/needs-demo/module.ts": expect.any(String),
    });
  });

  it.each([
    [["demo", "../x"], "Unknown module: ../x. Available: demo, needs-demo"],
    [["demo", "needs-demo", "--force"], "Unknown option: --force"],
    [[], "Specify the module name"],
  ])("%j exits 1 and changes nothing", async (args, message) => {
    const dir = await createProject("app", []);
    const before = await snapshotDir(dir, IGNORE);

    const outcome = await gatoAdd(dir, args);

    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain(message);
    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
  });
});
