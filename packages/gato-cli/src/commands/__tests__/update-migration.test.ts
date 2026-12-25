import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import {
  checkoutVersion,
  commitAll,
  git,
  makeLegacyProject,
  makeMigrationSource,
  PHASE_CONTENT,
} from "../../__tests__/migration-fixture.js";
import { generate } from "../../generate/index.js";
import type { Runner } from "../../process/runner.js";
import { update } from "../update.js";

// WHY: every test builds git repositories through several subprocesses and runs a full update;
// on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const SNAPSHOT_IGNORE = [".git", "node_modules"];
const STATE_KEYS = [
  "gatoVersion",
  "gatoRepo",
  "gatoFormat",
  "project",
  "locales",
  "defaultLocale",
  "modules",
  "projectModules",
  "ejected",
];
const MIGRATED_GITIGNORE =
  "node_modules\n/.gato/*\n!/.gato/state.json\n!/.gato/bin/\n/.gato/bin/*\n!/.gato/bin/gato.mjs\n.env\n";
const LEGACY_LAYOUT_MESSAGE =
  "This project uses the .wa/ layout of GatoJS 0.59 or older. Migrate it: npx gato-cli@latest update <version>";
const BOTH_DIFFER_MESSAGE =
  "Both .wa/kit.json and .gato/state.json exist and differ; keep the right one, commit, and run update again";
const RESOLVE_LINE =
  "Resolve the conflicts, then run: npm run gato -- generate && npm install";
const UNDO_LINE = "To undo the whole update: git restore . && git clean -fd";
const LEFTOVERS_HEADER =
  "These files still mention the .wa/ layout; update them by hand:";
const INSTALL_LINE =
  "Run npm install: package.json now asks for gato-cli ^0.21.0 and package-lock.json does not yet";
const TARGET_BUNDLE = '#!/usr/bin/env node\nconsole.log("gato");\n';

let source: string;
let v1: string;
let v2: string;
let log: ReturnType<typeof vi.fn<(line: string) => void>>;
const runner = vi.fn<Runner>(async () => {});

beforeAll(async () => {
  source = await makeMigrationSource();
  v1 = await checkoutVersion(source, "1.0.0");
  v2 = await checkoutVersion(source, "2.0.0");
});

afterAll(async () => {
  await removeTempDirs();
});

beforeEach(() => {
  log = vi.fn<(line: string) => void>();
  runner.mockReset();
  runner.mockImplementation(async () => {});
});

function lines(): string[] {
  return log.mock.calls.map(([line]) => line);
}

function runUpdate(
  projectDir: string,
  overrides: { dryRun?: boolean; install?: boolean } = {},
) {
  return update({
    projectDir,
    version: "2.0.0",
    baseKitDir: v1,
    targetKitDir: v2,
    dryRun: overrides.dryRun ?? false,
    install: overrides.install ?? false,
    cliVersion: "0.21.0",
    runner,
    log,
  });
}

async function readText(dir: string, path: string): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

async function readJson(
  dir: string,
  path: string,
): Promise<Record<string, unknown>> {
  return JSON.parse(await readText(dir, path)) as Record<string, unknown>;
}

async function put(dir: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

async function isIgnored(dir: string, path: string): Promise<boolean> {
  try {
    await git(dir, ["check-ignore", "-q", path]);
    return true;
  } catch {
    return false;
  }
}

async function gatoStateFrom(
  dir: string,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const legacy = await readJson(dir, ".wa/kit.json");
  const rest = Object.fromEntries(
    Object.entries(legacy).filter(([key]) => !key.startsWith("kit")),
  );
  return `${JSON.stringify(
    {
      gatoVersion: legacy.kitVersion,
      gatoRepo: "https://github.com/webamigos/gatojs.git",
      gatoFormat: legacy.kitFormat,
      ...rest,
      ...overrides,
    },
    null,
    2,
  )}\n`;
}

async function trackCurrentState(dir: string, content: string): Promise<void> {
  await put(dir, ".gato/state.json", content);
  await git(dir, ["add", "-f", ".gato/state.json"]);
  await git(dir, ["commit", "-q", "--no-verify", "-m", "current state"]);
}

async function untrackLegacyState(dir: string): Promise<void> {
  await git(dir, ["rm", "-q", "--cached", ".wa/kit.json"]);
  await git(dir, ["commit", "-q", "--no-verify", "-m", "untrack legacy"]);
  await writeFile(join(dir, ".git/info/exclude"), "/.wa/kit.json\n");
}

async function conflictedSettings(dir: string): Promise<void> {
  const settings = await readText(dir, ".claude/settings.json");
  await writeFile(
    join(dir, ".claude/settings.json"),
    settings.replace(
      '"Bash(npm run wa -- generate)"',
      '"Bash(npm run wa -- generate --watch)"',
    ),
  );
}

describe("update 2.0.0 on a .wa/ project from GatoJS 1.0.0", () => {
  let dir: string;
  let outcome: { exitCode: 0 | 1 };
  let report: string[];

  beforeAll(async () => {
    log = vi.fn<(line: string) => void>();
    dir = await makeLegacyProject();
    outcome = await runUpdate(dir);
    report = lines();
  });

  it("exits with 0", () => {
    expect(outcome).toEqual({ exitCode: 0 });
  });

  it("writes .gato/state.json with the gato keys in order", async () => {
    expect(Object.keys(await readJson(dir, ".gato/state.json"))).toEqual(
      STATE_KEYS,
    );
  });

  it("writes the target version, the new default repo and format 13", async () => {
    const state = await readJson(dir, ".gato/state.json");
    expect(state.gatoVersion).toBe("2.0.0");
    expect(state.gatoRepo).toBe("https://github.com/webamigos/gatojs.git");
    expect(state.gatoFormat).toBe(13);
    expect(state.project).toEqual({ name: "Acme", slug: "acme" });
    expect(state.locales).toEqual(["pl", "en"]);
    expect(Object.keys(state.modules as object)).toEqual(["core", "demo"]);
  });

  it("leaves no .wa/ directory and no kit/ directory", () => {
    expect(existsSync(join(dir, ".wa"))).toBe(false);
    expect(existsSync(join(dir, "kit"))).toBe(false);
  });

  it("writes the target bundle at .gato/bin/gato.mjs", async () => {
    expect(await readText(dir, ".gato/bin/gato.mjs")).toBe(TARGET_BUNDLE);
  });

  it("keeps .gato/phase byte for byte and still ignored", async () => {
    expect(await readText(dir, ".gato/phase")).toBe(PHASE_CONTENT);
    expect(await isIgnored(dir, ".gato/phase")).toBe(true);
  });

  it("tracks .gato/state.json and .gato/bin/gato.mjs", async () => {
    expect(await isIgnored(dir, ".gato/state.json")).toBe(false);
    expect(await isIgnored(dir, ".gato/bin/gato.mjs")).toBe(false);
  });

  it("replaces the .gato/ line of .gitignore with the allowlist in place", async () => {
    expect(await readText(dir, ".gitignore")).toBe(
      "node_modules\n/.gato/*\n!/.gato/state.json\n!/.gato/bin/\n/.gato/bin/*\n!/.gato/bin/gato.mjs\n.env\n",
    );
  });

  it("reports every region file as merged", () => {
    expect(report).toEqual(
      expect.arrayContaining([
        "Updating GatoJS 1.0.0 → 2.0.0",
        "  merged         .env.example",
        "  merged         docker-compose.yml",
        "  merged         prisma/schema/auth.prisma",
        "  merged         prisma/schema/organizations.prisma",
      ]),
    );
    expect(report.some((line) => line.startsWith("  conflict"))).toBe(false);
  });

  it("keeps the filled regions under gato: markers", async () => {
    expect(await readText(dir, ".env.example")).toBe(
      "DATABASE_URL=postgresql://postgres:postgres@localhost:5432/acme\nBETTER_AUTH_SECRET=change-me-to-a-random-string-of-at-least-32-chars\nADMIN_EMAIL=\n\n# gato:modules:start\n# demo\nDEMO_TOKEN=acme_demo_\nDEMO_SECRET=demo-secret-example\n# gato:modules:end\n",
    );
    expect(await readText(dir, "docker-compose.yml")).toBe(
      "name: acme\nservices:\n  # gato:services:start\n  demo:\n    image: demo:latest\n  # gato:services:end\n",
    );
  });

  it("renames the package.json scripts", async () => {
    expect((await readJson(dir, "package.json")).scripts).toEqual({
      dev: "next dev",
      gato: "node .gato/bin/gato.mjs",
      postinstall: "node .gato/bin/gato.mjs skills link",
    });
  });

  it("takes the target .claude/settings.json", async () => {
    expect(await readJson(dir, ".claude/settings.json")).toEqual({
      permissions: {
        allow: [
          "Bash(npm run gato -- generate)",
          "Bash(npm run gato -- doctor --files)",
        ],
      },
    });
  });

  it("leaves nothing for generate to change", async () => {
    await commitAll(dir, "update 2.0.0");
    await generate(dir);
    expect(await git(dir, ["status", "--porcelain"])).toBe("");
  });

  it("a second update 2.0.0 says the project is already on it and changes nothing", async () => {
    await git(dir, ["add", "-A"]);
    await git(dir, ["commit", "-q", "--no-verify", "--allow-empty", "-m", "x"]);
    const before = await snapshotDir(dir, SNAPSHOT_IGNORE);
    log = vi.fn<(line: string) => void>();
    expect(await runUpdate(dir)).toEqual({ exitCode: 0 });
    expect(lines()).toEqual(["Project is already on GatoJS 2.0.0"]);
    expect(await snapshotDir(dir, SNAPSHOT_IGNORE)).toEqual(before);
  });
});

describe("update --dry-run on a .wa/ project", () => {
  it("prints the move of the state file first", async () => {
    const dir = await makeLegacyProject();
    await runUpdate(dir, { dryRun: true });
    expect(lines()[0]).toBe("migrate: move .wa/kit.json to .gato/state.json");
  });

  it("writes nothing", async () => {
    const dir = await makeLegacyProject();
    const before = await snapshotDir(dir, SNAPSHOT_IGNORE);
    expect(await runUpdate(dir, { dryRun: true })).toEqual({ exitCode: 0 });
    expect(await snapshotDir(dir, SNAPSHOT_IGNORE)).toEqual(before);
    expect(await git(dir, ["status", "--porcelain"])).toBe("");
  });
});

describe("update on a .wa/ project with uncommitted changes", () => {
  it("stops before any migration write", async () => {
    const dir = await makeLegacyProject();
    await writeFile(join(dir, "src/i18n/config.ts"), "export const x = 1;\n");
    const before = await snapshotDir(dir, SNAPSHOT_IGNORE);
    await expect(runUpdate(dir)).rejects.toHaveProperty(
      "message",
      "Uncommitted changes in the project; commit or stash them before updating",
    );
    expect(await snapshotDir(dir, SNAPSHOT_IGNORE)).toEqual(before);
  });
});

describe("the migration overlay feeds the planner", () => {
  it("rewrites npm run wa in a project script that the three-way merge keeps", async () => {
    const dir = await makeLegacyProject(async (project) => {
      const pkg = JSON.parse(await readText(project, "package.json")) as {
        scripts: Record<string, string>;
      };
      pkg.scripts.db = "npm run wa -- generate && prisma migrate dev";
      await writeFile(
        join(project, "package.json"),
        `${JSON.stringify(pkg, null, 2)}\n`,
      );
    });
    expect(await runUpdate(dir)).toEqual({ exitCode: 0 });
    expect((await readJson(dir, "package.json")).scripts).toEqual({
      dev: "next dev",
      gato: "node .gato/bin/gato.mjs",
      postinstall: "node .gato/bin/gato.mjs skills link",
      db: "npm run gato -- generate && prisma migrate dev",
    });
  });
});

describe("M4: the gato-cli devDependency", () => {
  async function withCliDependency(range: string): Promise<string> {
    return makeLegacyProject(async (project) => {
      const pkg = JSON.parse(await readText(project, "package.json")) as {
        devDependencies: Record<string, string>;
      };
      pkg.devDependencies["gato-cli"] = range;
      await writeFile(
        join(project, "package.json"),
        `${JSON.stringify(pkg, null, 2)}\n`,
      );
    });
  }

  it("raises ^0.20.0 to the running ^0.21.0", async () => {
    const dir = await withCliDependency("^0.20.0");
    await runUpdate(dir);
    expect((await readJson(dir, "package.json")).devDependencies).toEqual({
      "gato-cli": "^0.21.0",
    });
  });

  it("replaces * with the running ^0.21.0 and asks for npm install", async () => {
    const dir = await withCliDependency("*");
    await runUpdate(dir);
    expect((await readJson(dir, "package.json")).devDependencies).toEqual({
      "gato-cli": "^0.21.0",
    });
    expect(lines()).toContain(INSTALL_LINE);
  });

  it.each(["file:../gato-cli.tgz", "workspace:*"])(
    "leaves gato-cli %s and asks for no npm install",
    async (range) => {
      const dir = await withCliDependency(range);
      await runUpdate(dir);
      expect((await readJson(dir, "package.json")).devDependencies).toEqual({
        "gato-cli": range,
      });
      expect(lines()).not.toContain(INSTALL_LINE);
    },
  );

  it("asks for npm install with --no-install after changing the range", async () => {
    const dir = await withCliDependency("^0.20.0");
    await runUpdate(dir, { install: false });
    expect(lines()).toContain(INSTALL_LINE);
  });

  it("does not ask for npm install when update runs it", async () => {
    const dir = await withCliDependency("^0.20.0");
    await runUpdate(dir, { install: true });
    expect(runner).toHaveBeenCalledWith("npm", ["install"], dir);
    expect(lines()).not.toContain(INSTALL_LINE);
  });

  it("does not ask for npm install when the range already covers the running version", async () => {
    const dir = await withCliDependency("^0.21.0");
    await runUpdate(dir, { install: false });
    expect(lines()).not.toContain(INSTALL_LINE);
    expect((await readJson(dir, "package.json")).devDependencies).toEqual({
      "gato-cli": "^0.21.0",
    });
  });

  it("adds gato-cli with a caret on the running version to a project without one and asks for npm install", async () => {
    const dir = await makeLegacyProject();
    await runUpdate(dir, { install: false });
    expect((await readJson(dir, "package.json")).devDependencies).toEqual({
      "gato-cli": "^0.21.0",
    });
    expect(
      lines().filter((line) => line.startsWith("Run npm install")),
    ).toEqual([INSTALL_LINE]);
  });

  it("does not ask for npm install when update runs it after adding gato-cli", async () => {
    const dir = await makeLegacyProject();
    await runUpdate(dir, { install: true });
    expect((await readJson(dir, "package.json")).devDependencies).toEqual({
      "gato-cli": "^0.21.0",
    });
    expect(runner).toHaveBeenCalledWith("npm", ["install"], dir);
    expect(lines()).not.toContain(INSTALL_LINE);
  });

  it("leaves gato-cli declared in dependencies and asks for no npm install", async () => {
    const dir = await makeLegacyProject(async (project) => {
      const pkg = JSON.parse(await readText(project, "package.json")) as {
        dependencies: Record<string, string>;
      };
      pkg.dependencies["gato-cli"] = "^0.20.0";
      await writeFile(
        join(project, "package.json"),
        `${JSON.stringify(pkg, null, 2)}\n`,
      );
    });
    await runUpdate(dir, { install: false });
    const pkg = await readJson(dir, "package.json");
    expect(pkg.dependencies).toMatchObject({ "gato-cli": "^0.20.0" });
    expect(pkg.devDependencies).toEqual({});
    expect(lines().some((line) => line.startsWith("Run npm install"))).toBe(
      false,
    );
  });
});

describe("M7: .gato/state.json must not be ignored", () => {
  it("stops naming the excludes file that ignores .gato/", async () => {
    const dir = await makeLegacyProject();
    const excludes = join(await makeTempDir("gato-excludes-"), "ignore");
    await writeFile(excludes, ".gato/\n");
    await git(dir, ["config", "core.excludesFile", excludes]);
    const error: unknown = await runUpdate(dir).catch((caught) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(excludes);
    expect((error as Error).message).toContain(".gato/state.json");
  });
});

describe("M8 and the undo line on a conflicted update", () => {
  it("exits with 1 and names gato in the resolve line", async () => {
    const dir = await makeLegacyProject(conflictedSettings);
    expect(await runUpdate(dir)).toEqual({ exitCode: 1 });
    expect(lines()).toContain(RESOLVE_LINE);
  });

  it("lists the conflicted .claude/settings.json as a leftover", async () => {
    const dir = await makeLegacyProject(conflictedSettings);
    await runUpdate(dir);
    const all = lines();
    const header = all.indexOf(LEFTOVERS_HEADER);
    expect(header).toBeGreaterThanOrEqual(0);
    expect(all.slice(header + 1)).toContain("  .claude/settings.json");
  });

  it("names .gato/state.json and .gato/bin/gato.mjs when this run created both", async () => {
    const dir = await makeLegacyProject(conflictedSettings);
    await runUpdate(dir);
    const all = lines();
    expect(all[all.indexOf(UNDO_LINE) + 1]).toBe(
      "To undo the migration too: rm -f .gato/state.json .gato/bin/gato.mjs && rmdir .gato/bin",
    );
  });

  it("does not name a .gato/bin/gato.mjs equal to the target that was already there", async () => {
    const dir = await makeLegacyProject(conflictedSettings);
    await put(dir, ".gato/bin/gato.mjs", TARGET_BUNDLE);
    await runUpdate(dir);
    const all = lines();
    expect(all[all.indexOf(UNDO_LINE) + 1]).toBe(
      "To undo the migration too: rm -f .gato/state.json",
    );
    expect(await readText(dir, ".gato/bin/gato.mjs")).toBe(TARGET_BUNDLE);
  });

  it("neither writes nor names a different .gato/bin/gato.mjs that was already there", async () => {
    const dir = await makeLegacyProject(conflictedSettings);
    const mine = '#!/usr/bin/env node\nconsole.log("mine");\n';
    await put(dir, ".gato/bin/gato.mjs", mine);
    await runUpdate(dir);
    const all = lines();
    expect(all[all.indexOf(UNDO_LINE) + 1]).toBe(
      "To undo the migration too: rm -f .gato/state.json",
    );
    expect(await readText(dir, ".gato/bin/gato.mjs")).toBe(mine);
  });
});

describe("8.4: which state file wins", () => {
  it("runs M2 to M5 on a project that has only a format-13 .gato/state.json", async () => {
    const dir = await makeLegacyProject();
    const current = await gatoStateFrom(dir, { gatoFormat: 13 });
    await git(dir, ["rm", "-q", ".wa/kit.json"]);
    await trackCurrentState(dir, current);
    expect(await runUpdate(dir)).toEqual({ exitCode: 0 });
    expect(await readText(dir, ".env.example")).toContain(
      "# gato:modules:start\n",
    );
    expect(await readText(dir, ".gitignore")).toBe(MIGRATED_GITIGNORE);
    expect((await readJson(dir, ".gato/state.json")).gatoVersion).toBe("2.0.0");
  });

  it("refuses a format-12 project at .gato/state.json and writes nothing", async () => {
    const dir = await makeLegacyProject();
    const current = await gatoStateFrom(dir, { gatoFormat: 12 });
    await git(dir, ["rm", "-q", ".wa/kit.json"]);
    await trackCurrentState(dir, current);
    const before = await snapshotDir(dir, SNAPSHOT_IGNORE);
    await expect(runUpdate(dir)).rejects.toHaveProperty(
      "message",
      "This project uses GatoJS format 12; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
    );
    expect(await snapshotDir(dir, SNAPSHOT_IGNORE)).toEqual(before);
  });

  it("removes .wa/kit.json when both hold the same state after key mapping", async () => {
    const dir = await makeLegacyProject();
    await trackCurrentState(dir, await gatoStateFrom(dir));
    expect(await runUpdate(dir)).toEqual({ exitCode: 0 });
    expect(existsSync(join(dir, ".wa/kit.json"))).toBe(false);
    expect((await readJson(dir, ".gato/state.json")).gatoVersion).toBe("2.0.0");
  });

  it("moves an untracked .gato/state.json to .gato/state.json.bak byte for byte when .wa/kit.json is tracked", async () => {
    const dir = await makeLegacyProject();
    const leftover = '{\n  "gatoVersion": "0.0.9"\n}\n';
    await put(dir, ".gato/state.json", leftover);
    expect(await runUpdate(dir)).toEqual({ exitCode: 0 });
    expect(await readText(dir, ".gato/state.json.bak")).toBe(leftover);
    expect((await readJson(dir, ".gato/state.json")).gatoVersion).toBe("2.0.0");
    expect(lines().some((line) => line.includes(".gato/state.json.bak"))).toBe(
      true,
    );
  });

  it("stops with nothing written when .gato/state.json.bak already exists", async () => {
    const dir = await makeLegacyProject();
    await put(dir, ".gato/state.json", '{\n  "gatoVersion": "0.0.9"\n}\n');
    await put(dir, ".gato/state.json.bak", "older backup\n");
    const before = await snapshotDir(dir, SNAPSHOT_IGNORE);
    const error: unknown = await runUpdate(dir).catch((caught) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(".gato/state.json.bak");
    expect(await snapshotDir(dir, SNAPSHOT_IGNORE)).toEqual(before);
  });

  it("uses a tracked .gato/state.json over an untracked .wa/kit.json and removes the legacy file", async () => {
    const dir = await makeLegacyProject();
    await trackCurrentState(dir, await gatoStateFrom(dir));
    await untrackLegacyState(dir);
    const legacy = JSON.parse(await readText(dir, ".wa/kit.json")) as Record<
      string,
      unknown
    >;
    await writeFile(
      join(dir, ".wa/kit.json"),
      `${JSON.stringify({ ...legacy, kitVersion: "0.9.0" }, null, 2)}\n`,
    );
    expect(await runUpdate(dir)).toEqual({ exitCode: 0 });
    expect(lines()).toContain("Updating GatoJS 1.0.0 → 2.0.0");
    expect(existsSync(join(dir, ".wa/kit.json"))).toBe(false);
  });

  it("stops when both are tracked and differ, writing nothing", async () => {
    const dir = await makeLegacyProject();
    await trackCurrentState(
      dir,
      await gatoStateFrom(dir, { gatoVersion: "0.9.0" }),
    );
    const before = await snapshotDir(dir, SNAPSHOT_IGNORE);
    await expect(runUpdate(dir)).rejects.toHaveProperty(
      "message",
      BOTH_DIFFER_MESSAGE,
    );
    expect(await snapshotDir(dir, SNAPSHOT_IGNORE)).toEqual(before);
  });

  it("stops when both are untracked and differ, writing nothing", async () => {
    const dir = await makeLegacyProject();
    await untrackLegacyState(dir);
    await put(
      dir,
      ".gato/state.json",
      await gatoStateFrom(dir, { gatoVersion: "0.9.0" }),
    );
    const before = await snapshotDir(dir, SNAPSHOT_IGNORE);
    await expect(runUpdate(dir)).rejects.toHaveProperty(
      "message",
      BOTH_DIFFER_MESSAGE,
    );
    expect(await snapshotDir(dir, SNAPSHOT_IGNORE)).toEqual(before);
  });

  it("names .gato/state.json when neither state file exists", async () => {
    const dir = await makeLegacyProject();
    await git(dir, ["rm", "-q", ".wa/kit.json"]);
    await git(dir, ["commit", "-q", "--no-verify", "-m", "no state"]);
    await expect(runUpdate(dir)).rejects.toHaveProperty(
      "message",
      `No .gato/state.json in ${dir}; this is not a GatoJS project`,
    );
  });
});

describe("refusals", () => {
  it("refuses a format-12 target, writing nothing", async () => {
    const dir = await makeLegacyProject(async (project) => {
      const legacy = JSON.parse(
        await readText(project, ".wa/kit.json"),
      ) as Record<string, unknown>;
      await writeFile(
        join(project, ".wa/kit.json"),
        `${JSON.stringify({ ...legacy, kitVersion: "0.9.0" }, null, 2)}\n`,
      );
    });
    const before = await snapshotDir(dir, SNAPSHOT_IGNORE);
    await expect(
      update({
        projectDir: dir,
        version: "1.0.0",
        baseKitDir: v1,
        targetKitDir: v1,
        dryRun: false,
        install: false,
        cliVersion: "0.21.0",
        runner,
        log,
      }),
    ).rejects.toHaveProperty(
      "message",
      "GatoJS 1.0.0 uses the .wa/ layout; update to 0.60.0 or later",
    );
    expect(await snapshotDir(dir, SNAPSHOT_IGNORE)).toEqual(before);
  });

  it("generate on a .wa/ project stops with the migrate message", async () => {
    const dir = await makeLegacyProject();
    await expect(generate(dir)).rejects.toHaveProperty(
      "message",
      LEGACY_LAYOUT_MESSAGE,
    );
  });

  it("generate on a .wa/ project writes nothing", async () => {
    const dir = await makeLegacyProject();
    const before = await snapshotDir(dir, SNAPSHOT_IGNORE);
    await generate(dir).catch(() => undefined);
    expect(await snapshotDir(dir, SNAPSHOT_IGNORE)).toEqual(before);
  });
});
