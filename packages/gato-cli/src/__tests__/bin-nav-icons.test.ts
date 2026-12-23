import { execFile } from "node:child_process";
import { cp } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { makeTempDir, removeTempDirs, snapshotDir } from "./helpers.js";
import {
  addProjectModule,
  generatedNavIcons,
  installLucide,
  installLucidePackage,
  moduleSource,
  NO_LIST_NOTE,
  NOT_CHECKED_NOTE,
  writeModule,
} from "./nav-icons-kit.js";

// WHY: the test bundles src/bin.ts once with esbuild and runs it with node; a loaded runner needs more than 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));

let bundle: string;

type Outcome = { code: number; stdout: string; stderr: string };

async function cliGenerate(cwd: string): Promise<Outcome> {
  try {
    const { stdout, stderr } = await run("node", [bundle, "generate"], { cwd });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
  }
}

async function projectWithIcon(icon: string): Promise<string> {
  const dir = join(await makeTempDir("gato-bin-nav-icons-"), "app");
  await cp(join(here, "../generate/__tests__/fixtures/minimal"), dir, {
    recursive: true,
  });
  await addProjectModule(dir, "invoices", moduleSource(icon));
  return dir;
}

beforeAll(async () => {
  const outDir = await makeTempDir("gato-bin-nav-icons-bundle-");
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

describe("the bundled CLI runs generate", () => {
  it("prints that the icon names were not checked and exits with 0 without lucide-react", async () => {
    const dir = await projectWithIcon("receipt");
    const outcome = await cliGenerate(dir);
    expect(outcome.code).toBe(0);
    expect(outcome.stdout.split("\n")).toContain(NOT_CHECKED_NOTE);
    expect(await generatedNavIcons(dir)).toEqual({ receipt: "ReceiptIcon" });
  });

  it("prints that the icon list was not found, without asking for npm install", async () => {
    const dir = await projectWithIcon("receipt");
    await installLucidePackage(dir);
    const outcome = await cliGenerate(dir);
    expect(outcome.code).toBe(0);
    expect(outcome.stdout.split("\n")).toContain(NO_LIST_NOTE);
    expect(outcome.stdout).not.toContain("npm install");
  });

  it("prints the icon of a GatoJS module that lucide-react does not have and exits with 0", async () => {
    const dir = await projectWithIcon("receipt");
    await installLucide(dir, ["receipt"]);
    await writeModule(dir, "demo", moduleSource("webhook"));
    const outcome = await cliGenerate(dir);
    expect(outcome.code).toBe(0);
    expect(outcome.stdout.split("\n")).toContain(
      'Module "demo" uses the icon "webhook", which the installed lucide-react does not have. Run npm install.',
    );
  });

  it("prints no note when the names were checked", async () => {
    const dir = await projectWithIcon("receipt");
    await installLucide(dir, ["receipt"]);
    const outcome = await cliGenerate(dir);
    expect(outcome.code).toBe(0);
    expect(outcome.stdout.split("\n")).toContain(
      "changed src/nav-icons.generated.ts",
    );
    expect(outcome.stdout + outcome.stderr).not.toContain("not checked");
  });

  it("prints the unknown icon, exits with 1 and changes nothing", async () => {
    const dir = await projectWithIcon("recipt");
    await installLucide(dir, ["receipt"]);
    const before = await snapshotDir(dir, []);
    const outcome = await cliGenerate(dir);
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toBe(
      'src/features/invoices/module.ts: unknown icon "recipt" in module invoices. Did you mean "receipt"? All names: https://lucide.dev/icons\n',
    );
    expect(await snapshotDir(dir, [])).toEqual(before);
  });
});
