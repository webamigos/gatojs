import { execFile } from "node:child_process";
import { mkdir, rm, symlink, writeFile } from "node:fs/promises";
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
import type { GatoState, ModuleManifest } from "../manifest/schema.js";
import { writeState } from "../manifest/state.js";
import { makeTempDir, removeTempDirs } from "./helpers.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const TIMEOUT = 60_000;

const HEALTHY_SETTINGS = {
  hooks: {
    PreToolUse: [
      {
        hooks: ["block-comments", "protect-tests", "protect-gato-files"].map(
          (hook) => ({
            type: "command",
            command: `node ".claude/hooks/${hook}.mjs"`,
          }),
        ),
      },
    ],
  },
};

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

function manifest(): ModuleManifest {
  return {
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
  };
}

function state(files: Record<string, string>): GatoState {
  return {
    kitVersion: "0.1.0",
    kitRepo: "https://github.com/webamigos/wa-kit.git",
    kitFormat: 13,
    project: { name: "App", slug: "app" },
    locales: ["pl", "en"],
    defaultLocale: "pl",
    modules: {
      core: { version: "0.1.0", manifest: manifest(), files },
    },
    projectModules: {},
    ejected: {},
  };
}

async function put(relative: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, relative)), { recursive: true });
  await writeFile(join(dir, relative), content);
}

async function healthyProject(): Promise<void> {
  await writeState(dir, state({}));
  await put(".claude/settings.json", JSON.stringify(HEALTHY_SETTINGS));
  await put(".agents/skills/gato-task/SKILL.md", "skill\n");
  await mkdir(join(dir, ".claude/skills"), { recursive: true });
  await symlink(
    "../../.agents/skills/gato-task",
    join(dir, ".claude/skills/gato-task"),
  );
  await put("AGENTS.md", "a".repeat(24093));
  await put("package.json", '{ "devDependencies": { "gato-cli": "*" } }\n');
  await put("node_modules/.bin/gato", "bin\n");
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
  dir = await makeTempDir("gato-bin-agents-");
});

afterAll(async () => {
  await removeTempDirs();
});

describe("the bundled CLI: doctor --agents", () => {
  it("prints no problems and exits 0 for a healthy project", async () => {
    await healthyProject();
    expect(await cli(["doctor", "--agents"])).toEqual({
      code: 0,
      stdout: "Agent setup: no problems\nTask mode: run npm run task:mode\n",
      stderr: "",
    });
  });

  it("exits 1 with a message and no stack trace for invalid settings JSON", async () => {
    await healthyProject();
    await put(".claude/settings.json", "{ not json");
    const outcome = await cli(["doctor", "--agents"]);
    expect(outcome.code).toBe(1);
    expect(outcome.stdout).toContain(".claude/settings.json is not valid JSON");
    expect(outcome.stderr).toBe("");
  });

  it("exits 0 with the phase warning for a stale .gato/phase file", async () => {
    await healthyProject();
    await put(".gato/phase", "implement");
    const outcome = await cli(["doctor", "--agents"]);
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toContain(
      "phase file present: implement; remove it when no implementer is running\n",
    );
  });

  it("does not need .gato/state.json", async () => {
    await healthyProject();
    await rm(join(dir, ".gato"), { recursive: true });
    expect((await cli(["doctor", "--agents"])).code).toBe(0);
  });
});

describe("the bundled CLI: doctor --agents --files", () => {
  it("runs both reports and exits 0 when both are fine", async () => {
    await healthyProject();
    const outcome = await cli(["doctor", "--agents", "--files"]);
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toContain("Agent setup: no problems");
    expect(outcome.stdout).toContain("GatoJS files: no changes");
  });

  it("exits 1 when agents has a problem and files is fine", async () => {
    await healthyProject();
    await put("AGENTS.md", "a".repeat(31745));
    const outcome = await cli(["doctor", "--agents", "--files"]);
    expect(outcome.code).toBe(1);
    expect(outcome.stdout).toContain(
      "AGENTS.md is 31745 bytes; the limit is 31744",
    );
    expect(outcome.stdout).toContain("GatoJS files: no changes");
  });

  it("exits 1 when files has a problem and agents is fine", async () => {
    await healthyProject();
    await writeState(dir, state({ "src/a.ts": "0".repeat(64) }));
    await put("src/a.ts", "y");
    const outcome = await cli(["doctor", "--agents", "--files"]);
    expect(outcome.code).toBe(1);
    expect(outcome.stdout).toContain("Agent setup: no problems");
    expect(outcome.stdout).toContain("src/a.ts");
  });

  it("exits 1 when both have problems and prints both", async () => {
    await healthyProject();
    await writeState(dir, state({ "src/a.ts": "0".repeat(64) }));
    await put("src/a.ts", "y");
    await put("AGENTS.md", "a".repeat(31745));
    const outcome = await cli(["doctor", "--agents", "--files"]);
    expect(outcome.code).toBe(1);
    expect(outcome.stdout).toContain("AGENTS.md is 31745 bytes");
    expect(outcome.stdout).toContain("src/a.ts");
  });
});

describe("the bundled CLI: doctor --files alone", () => {
  it("does not print the agent setup report and keeps its exit code", async () => {
    await writeState(dir, state({}));
    const outcome = await cli(["doctor", "--files"]);
    expect(outcome.code).toBe(0);
    expect(outcome.stdout).toContain("GatoJS files: no changes");
    expect(outcome.stdout).not.toContain("Agent setup");
    expect(outcome.stdout).not.toContain("Task mode");
  });
});

describe("the bundled CLI: doctor without a flag", () => {
  const JOBS_HINT = "Run npx gato doctor --jobs to check the worker and Redis.";

  async function installJobs(files: Record<string, string> = {}) {
    const project = state(files);
    await writeState(dir, {
      ...project,
      modules: {
        ...project.modules,
        jobs: {
          version: "0.1.0",
          manifest: { ...manifest(), name: "jobs", files: [] },
          files: {},
        },
      },
    });
  }

  async function changeGatoFile(): Promise<void> {
    await writeState(dir, state({ "src/a.ts": "0".repeat(64) }));
    await put("src/a.ts", "y");
  }

  function lastLine({ stdout }: Outcome): string | undefined {
    return stdout.trimEnd().split("\n").at(-1);
  }

  it("prints the files and the agents result and exits 0 for a healthy project", async () => {
    await healthyProject();
    const outcome = await cli(["doctor"]);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout).toContain("GatoJS files: no changes\n");
    expect(outcome.stdout).toContain("Agent setup: no problems\n");
    expect(outcome.code).toBe(0);
  });

  it("exits 1 when only the files check fails, and still prints the agents result", async () => {
    await healthyProject();
    await changeGatoFile();
    const outcome = await cli(["doctor"]);
    expect(outcome.stdout).toContain("  modified  src/a.ts\n");
    expect(outcome.stdout).toContain("Agent setup: no problems\n");
    expect(outcome.code).toBe(1);
  });

  it("exits 1 when only the agents check fails, and still prints the files result", async () => {
    await healthyProject();
    await put("AGENTS.md", "a".repeat(31745));
    const outcome = await cli(["doctor"]);
    expect(outcome.stdout).toContain("GatoJS files: no changes\n");
    expect(outcome.stdout).toContain(
      "AGENTS.md is 31745 bytes; the limit is 31744",
    );
    expect(outcome.code).toBe(1);
  });

  it("exits 1 when both checks fail and prints both", async () => {
    await healthyProject();
    await changeGatoFile();
    await put("AGENTS.md", "a".repeat(31745));
    const outcome = await cli(["doctor"]);
    expect(outcome.stdout).toContain("  modified  src/a.ts\n");
    expect(outcome.stdout).toContain("AGENTS.md is 31745 bytes");
    expect(outcome.code).toBe(1);
  });

  it("exits 1 and names the missing state file outside a GatoJS project", async () => {
    const outcome = await cli(["doctor"]);
    expect(outcome.stdout + outcome.stderr).toContain("No .gato/state.json in");
    expect(outcome.code).toBe(1);
  });

  it("with the jobs module ends with the hint and does not check the worker", async () => {
    await healthyProject();
    await installJobs();
    const outcome = await cli(["doctor"]);
    expect(lastLine(outcome)).toBe(JOBS_HINT);
    expect(outcome.stdout).not.toContain("jobs: ");
    expect(outcome.code).toBe(0);
  });

  it("with the jobs module the hint is the last line also after a failed check and the gato-cli warning", async () => {
    await healthyProject();
    await installJobs({ "src/a.ts": "0".repeat(64) });
    await put("src/a.ts", "y");
    await put("package.json", '{ "devDependencies": {} }\n');
    const outcome = await cli(["doctor"]);
    expect(outcome.stdout).toContain("  modified  src/a.ts\n");
    expect(outcome.stdout).toContain("gato-cli is not in package.json");
    expect(lastLine(outcome)).toBe(JOBS_HINT);
    expect(outcome.code).toBe(1);
  });

  it("without the jobs module says nothing about it", async () => {
    await healthyProject();
    const outcome = await cli(["doctor"]);
    expect(outcome.stdout).toContain("GatoJS files: no changes\n");
    expect(outcome.stdout).not.toContain("--jobs");
  });

  it.each([[["--files"]], [["--agents"]], [["--files", "--agents"]]])(
    "with %j the jobs module adds no hint",
    async (flags) => {
      await healthyProject();
      await installJobs();
      const outcome = await cli(["doctor", ...flags]);
      expect(outcome.code).toBe(0);
      expect(outcome.stdout).not.toContain("--jobs");
    },
  );
});
