import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { usage } from "../cli.js";
import { bundleCli } from "./bundle-cli.js";
import {
  createProjectFromTag,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
} from "./helpers.js";
import { checkoutVersion, commitAll } from "./migration-fixture.js";
import { runProcess, type Outcome } from "./run-process.js";

// WHY: the test bundles src/bin.ts once with esbuild and runs it with node; a loaded runner needs more than 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const NOT_A_PROJECT = "this is not a GatoJS project";
const NEW_NOT_A_PROJECT =
  "No .gato/state.json here: run npx gato-cli@latest new inside a GatoJS project";
const SUBFOLDERS = ["src", "docs", "packages/env"];
const OUTSIDE_A_PROJECT = ["create", "help", "version"];
const AUTH_MODULE = "src/features/auth/module.ts";

let bundle: string;
let kit: string;
let kitAtProjectVersion: string;
let template: string;

async function put(dir: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

function text(dir: string, path: string): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

function cli(args: string[], cwd: string): Promise<Outcome> {
  return runProcess("node", [bundle, ...args], { cwd });
}

async function project(name = "app"): Promise<string> {
  const dir = join(await makeTempDir("gato-subfolder-"), name);
  await cp(template, dir, { recursive: true });
  return dir;
}

beforeAll(async () => {
  bundle = join(await makeTempDir("gato-subfolder-bundle-"), "gato.mjs");
  await bundleCli({
    outfile: bundle,
    distribution: "bundle",
    version: "0.42.0",
  });
  kit = await makeTaggedKit(async (kitDir) => {
    await cp(bundle, join(kitDir, ".gato/bin/gato.mjs"));
    await writeFile(join(kitDir, AUTH_MODULE), "export const auth = 'kit';\n");
  });
  kitAtProjectVersion = await checkoutVersion(kit, "0.1.0");
  template = await createProjectFromTag(kit, "app", ["demo"]);
  await put(template, ".gitignore", "node_modules\n");
  await put(template, "node_modules/.bin/gato", "bin\n");
  await put(template, "docs/notes.md", "notes\n");
  await put(template, "packages/env/package.json", '{ "name": "env" }\n');
  await put(
    template,
    ".agents/skills/gato-task/SKILL.md",
    "---\nname: gato-task\n---\n",
  );
  await put(template, ".gato/phase", "implement\n");
  await put(template, "src/modules.client.generated.ts", "stale\n");
  const packageJson = JSON.parse(await text(template, "package.json")) as {
    devDependencies: Record<string, string>;
  };
  packageJson.devDependencies = { "gato-cli": "^0.42.0" };
  await put(
    template,
    "package.json",
    `${JSON.stringify(packageJson, null, 2)}\n`,
  );
  await commitAll(template, "project");
});

afterAll(removeTempDirs);

type Case = {
  command: string;
  args: () => string[];
  code: number;
  prints: string;
  changed?: { path: string; contains: string };
  removed?: string;
  before?: (dir: string) => Promise<void>;
};

async function asGatoCheckout(dir: string): Promise<void> {
  await cp(join(kitAtProjectVersion, "gato"), join(dir, "gato"), {
    recursive: true,
  });
}

const PROJECT_COMMANDS: Case[] = [
  {
    command: "generate",
    args: () => ["generate"],
    code: 0,
    prints: "changed src/modules.client.generated.ts",
    changed: {
      path: "src/modules.client.generated.ts",
      contains: "authClientPlugins",
    },
  },
  {
    command: "doctor",
    args: () => ["doctor", "--files"],
    code: 0,
    prints: "GatoJS files: no changes",
  },
  {
    command: "doctor",
    args: () => ["doctor", "--jobs"],
    code: 0,
    prints: "jobs: nothing to check",
  },
  {
    command: "doctor",
    args: () => ["doctor", "--agents"],
    code: 1,
    prints: "phase file present: implement",
  },
  {
    command: "list",
    args: () => ["list", "--source", kitAtProjectVersion],
    code: 0,
    prints: "  demo 0.3.0",
  },
  {
    command: "locales",
    args: () => ["locales", "en,de"],
    code: 0,
    prints: "de",
    changed: { path: ".gato/state.json", contains: '"de"' },
  },
  {
    command: "new",
    args: () => ["new", "feature", "billing"],
    code: 0,
    prints: "src/features/billing/module.ts",
    changed: { path: "src/features/billing/module.ts", contains: "billing" },
  },
  {
    command: "eject",
    args: () => ["eject", AUTH_MODULE, "--reason", "own login"],
    code: 0,
    prints: `Ejected ${AUTH_MODULE}`,
    changed: { path: ".gato/state.json", contains: "own login" },
  },
  {
    command: "eject",
    args: () => [
      "eject",
      "--undo",
      AUTH_MODULE,
      "--source",
      kitAtProjectVersion,
    ],
    code: 0,
    prints: `Restored ${AUTH_MODULE} from GatoJS 0.1.0`,
    before: (dir) => put(dir, AUTH_MODULE, "changed\n"),
    changed: { path: AUTH_MODULE, contains: "auth" },
  },
  {
    command: "add",
    args: () => [
      "add",
      "needs-demo",
      "--source",
      kitAtProjectVersion,
      "--no-install",
    ],
    code: 0,
    prints: "needs-demo",
    changed: { path: ".gato/state.json", contains: '"needs-demo"' },
  },
  {
    command: "remove",
    args: () => ["remove", "demo", "--no-install"],
    code: 0,
    prints: "demo",
    removed: "src/features/demo/module.ts",
  },
  {
    command: "update",
    args: () => ["update", "0.2.0", "--source", kit, "--no-install"],
    code: 0,
    prints: "Updating GatoJS 0.1.0 → 0.2.0",
    changed: { path: AUTH_MODULE, contains: "export const auth = 'kit';" },
  },
  {
    command: "state",
    args: () => ["state", "sync"],
    code: 0,
    prints: "Updated .gato/state.json",
    before: asGatoCheckout,
    changed: { path: ".gato/state.json", contains: '"needs-demo"' },
  },
  {
    command: "skills",
    args: () => ["skills", "link"],
    code: 0,
    prints: "linked .claude/skills/gato-task",
    changed: {
      path: ".claude/skills/gato-task/SKILL.md",
      contains: "gato-task",
    },
  },
];

describe("every command that reads the project works in its subfolders", () => {
  it("the table covers every command of the usage text", () => {
    const named = [...usage().matchAll(/^ {2}npx gato(?:-cli@latest)? (\S+)/gm)]
      .map(([, command]) => command)
      .filter((command) => !OUTSIDE_A_PROJECT.includes(command));
    expect(
      [...new Set(PROJECT_COMMANDS.map(({ command }) => command))].sort(),
    ).toEqual([...new Set(named)].sort());
  });

  describe.each(SUBFOLDERS)("in %s", (subfolder) => {
    it.each(PROJECT_COMMANDS)(
      "$command prints $prints",
      async ({ args, code, prints, changed, removed, before }) => {
        const dir = await project();
        await before?.(dir);
        const outcome = await cli(args(), join(dir, subfolder));
        const output = outcome.stdout + outcome.stderr;
        expect(output).toContain(prints);
        expect(output).not.toContain("a stranger's package");
        expect(outcome.code, output).toBe(code);
        if (changed) {
          expect(await text(dir, changed.path)).toContain(changed.contains);
        }
        if (removed !== undefined) {
          expect(existsSync(join(dir, removed))).toBe(false);
        }
        for (const path of [".gato", ".claude", "src"]) {
          expect(existsSync(join(dir, subfolder, path)), path).toBe(false);
        }
      },
    );
  });
});

describe("the project that a command picks", () => {
  it("is the nearest one of two nested projects", async () => {
    const outer = await project("outer");
    const inner = join(outer, "examples/inner");
    await cp(template, inner, { recursive: true });
    const outcome = await cli(["generate"], join(inner, "docs"));
    expect(outcome.code, outcome.stderr).toBe(0);
    expect(await text(inner, "src/modules.client.generated.ts")).not.toBe(
      "stale\n",
    );
    expect(await text(outer, "src/modules.client.generated.ts")).toBe(
      "stale\n",
    );
  });

  it("is not the outer one for a .wa/ project inside it", async () => {
    const outer = await project("outer");
    await put(outer, "old/.wa/kit.json", "{}\n");
    const outcome = await cli(["generate"], join(outer, "old"));
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain(
      "This project uses the .wa/ layout of GatoJS 0.59 or older",
    );
    expect(await text(outer, "src/modules.client.generated.ts")).toBe(
      "stale\n",
    );
  });

  it.each([
    [["generate"], NOT_A_PROJECT],
    [["doctor", "--files"], NOT_A_PROJECT],
    [["doctor", "--jobs"], NOT_A_PROJECT],
    [["list"], NOT_A_PROJECT],
    [["locales"], NOT_A_PROJECT],
    [["new", "feature", "billing"], NEW_NOT_A_PROJECT],
    [["eject", "a.ts", "--reason", "x"], NOT_A_PROJECT],
    [["eject", "--undo", "a.ts"], NOT_A_PROJECT],
    [["add", "demo"], NOT_A_PROJECT],
    [["remove", "demo"], NOT_A_PROJECT],
    [["update", "0.2.0"], NOT_A_PROJECT],
  ])("does not exist outside a project: %j", async (args, message) => {
    const dir = await makeTempDir("gato-subfolder-outside-");
    await mkdir(join(dir, "src"));
    const outcome = await cli(args, join(dir, "src"));
    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain(message);
  });
});

describe("paths given from a subfolder", () => {
  async function ejected(dir: string): Promise<string[]> {
    const state = JSON.parse(await text(dir, ".gato/state.json")) as {
      ejected: Record<string, unknown>;
    };
    return Object.keys(state.ejected);
  }

  it.each([
    ["src", "features/auth/module.ts"],
    ["src", AUTH_MODULE],
    ["src/features/auth", "module.ts"],
    ["docs", "../src/features/auth/module.ts"],
  ])("from %s eject %s takes the auth module", async (subfolder, file) => {
    const dir = await project();
    const outcome = await cli(
      ["eject", file, "--reason", "own login"],
      join(dir, subfolder),
    );
    expect(outcome.code, outcome.stderr).toBe(0);
    expect(await ejected(dir)).toEqual([AUTH_MODULE]);
  });

  it("from src eject --undo restores a file named from there", async () => {
    const dir = await project();
    await put(dir, AUTH_MODULE, "changed\n");
    const outcome = await cli(
      [
        "eject",
        "--undo",
        "features/auth/module.ts",
        "--source",
        kitAtProjectVersion,
      ],
      join(dir, "src"),
    );
    expect(outcome.code, outcome.stderr).toBe(0);
    expect(await text(dir, AUTH_MODULE)).not.toBe("changed\n");
  });

  it("from src a file outside the project is still refused", async () => {
    const dir = await project();
    await writeFile(join(dir, "../outside.ts"), "x\n");
    const outcome = await cli(
      ["eject", "../../outside.ts", "--reason", "x"],
      join(dir, "src"),
    );
    expect(outcome.code).toBe(1);
    expect(await ejected(dir)).toEqual([]);
  });

  async function besideKit(): Promise<string> {
    const dir = await project();
    await cp(kitAtProjectVersion, join(dir, "../kit"), { recursive: true });
    return dir;
  }

  it("a relative --source counts from the user's directory", async () => {
    const dir = await besideKit();
    const outcome = await cli(
      ["list", "--source", "../../kit"],
      join(dir, "src"),
    );
    expect(outcome.stdout).toContain("Available:\n  needs-demo 0.4.0");
  });

  it("a relative gatoRepo of the state counts from the project", async () => {
    const dir = await besideKit();
    const state = JSON.parse(await text(dir, ".gato/state.json")) as object;
    await put(
      dir,
      ".gato/state.json",
      JSON.stringify({ ...state, gatoRepo: "../kit" }),
    );
    const outcome = await cli(["list"], join(dir, "src"));
    expect(outcome.stdout).toContain("Available:\n  needs-demo 0.4.0");
  });
});

describe("create inside a project", () => {
  it("writes into the user's directory and leaves the outer project alone", async () => {
    const dir = await project();
    const before = await text(dir, ".gato/state.json");
    const source = join(dir, "../kit");
    await cp(kitAtProjectVersion, source, { recursive: true });
    const outcome = await cli(
      [
        "create",
        "shop",
        "--yes",
        "--no-install",
        "--no-git",
        "--source",
        relative(join(dir, "docs"), source),
      ],
      join(dir, "docs"),
    );
    expect(outcome.code, outcome.stderr).toBe(0);
    expect(existsSync(join(dir, "docs/shop/.gato/state.json"))).toBe(true);
    expect(existsSync(join(dir, "shop"))).toBe(false);
    expect(await text(dir, ".gato/state.json")).toBe(before);
  });
});

describe("commands named in the output of a subfolder", () => {
  function ejectAuth(dir: string): Promise<Outcome> {
    return cli(["eject", AUTH_MODULE, "--reason", "x"], join(dir, "src"));
  }

  it("are npx gato when the project has the local bin", async () => {
    const dir = await project();
    expect((await ejectAuth(dir)).stdout).toBe(
      `Ejected ${AUTH_MODULE}; npx gato update will merge it instead of replacing it\n`,
    );
  });

  it("are npm run gato when the project has only the bundle", async () => {
    const dir = await project();
    await rm(join(dir, "node_modules"), { recursive: true });
    expect(existsSync(join(dir, ".gato/bin/gato.mjs"))).toBe(true);
    expect((await ejectAuth(dir)).stdout).toBe(
      `Ejected ${AUTH_MODULE}; npm run gato -- update will merge it instead of replacing it\n`,
    );
  });
});
