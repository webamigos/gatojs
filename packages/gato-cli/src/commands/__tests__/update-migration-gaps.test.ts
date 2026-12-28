import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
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
import {
  createProjectFromTag,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import {
  checkoutVersion,
  git,
  makeLegacyProject,
  makeMigrationSource,
} from "../../__tests__/migration-fixture.js";
import type { Runner } from "../../process/runner.js";
import { update } from "../update.js";

// WHY: every test builds git repositories through several subprocesses and runs a full update;
// on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const SNAPSHOT_IGNORE = [".git", "node_modules"];
const ALLOWLIST_GITIGNORE =
  "node_modules\n/.gato/*\n!/.gato/state.json\n!/.gato/bin/\n/.gato/bin/*\n!/.gato/bin/gato.mjs\n.env\n";
const UNDO_LINE = "To undo the whole update: git restore . && git clean -fd";
const UNDO_PREFIX = "To undo the migration too";
const LEFTOVERS_HEADER =
  "These files still mention the .wa/ layout; update them by hand:";
const NOTES_LINE =
  "Release notes: https://github.com/webamigos/gatojs/releases";
const INSTALL_LINE =
  "Run npm install: package.json now asks for gato-cli ^0.21.0 and package-lock.json does not yet";
const MOVE_STEP = "migrate: move .wa/kit.json to .gato/state.json";
const DROP_STEP = "migrate: remove .wa/kit.json; keep .gato/state.json";
const BACKUP_STEP =
  "migrate: move the untracked .gato/state.json to .gato/state.json.bak; keep that backup";
const REGION_STEPS = [
  "migrate: rename the wa: region markers of .env.example to gato:",
  "migrate: rename the wa: region markers of docker-compose.yml to gato:",
  "migrate: rename the wa: region markers of prisma/schema/auth.prisma to gato:",
  "migrate: rename the wa: region markers of prisma/schema/organizations.prisma to gato:",
];
const SCRIPTS_STEP = "migrate: rename the wa scripts of package.json to gato";
const SET_CLI_STEP = "migrate: set gato-cli to ^0.21.0 in package.json";
const ADD_CLI_STEP = "migrate: add gato-cli to package.json";
const GITIGNORE_STEP =
  "migrate: replace the .gato/ line of .gitignore with the .gato/ allowlist";
const DRY_HEADER = "Update plan for GatoJS 1.0.0 → 2.0.0 (project not changed)";
const TARGET_BUNDLE = '#!/usr/bin/env node\nconsole.log("gato");\n';
const REGION_FILES = [
  ".env.example",
  "docker-compose.yml",
  "prisma/schema/auth.prisma",
  "prisma/schema/organizations.prisma",
];

let v1: string;
let v2: string;
let log: ReturnType<typeof vi.fn<(line: string) => void>>;
const runner = vi.fn<Runner>(async () => {});

beforeAll(async () => {
  const source = await makeMigrationSource();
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

function undoLines(): string[] {
  return lines().filter((line) => line.startsWith(UNDO_PREFIX));
}

function runUpdate(
  projectDir: string,
  overrides: {
    dryRun?: boolean;
    install?: boolean;
    cliVersion?: string;
    targetKitDir?: string;
  } = {},
) {
  return update({
    projectDir,
    version: "2.0.0",
    baseKitDir: v1,
    targetKitDir: overrides.targetKitDir ?? v2,
    dryRun: overrides.dryRun ?? false,
    install: overrides.install ?? false,
    cliVersion: "cliVersion" in overrides ? overrides.cliVersion : "0.21.0",
    runner,
    log,
  });
}

async function readText(dir: string, path: string): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

async function gatoStateFrom(dir: string): Promise<string> {
  const legacy = JSON.parse(await readText(dir, ".wa/kit.json")) as Record<
    string,
    unknown
  >;
  const rest = Object.fromEntries(
    Object.entries(legacy).filter(([key]) => !key.startsWith("kit")),
  );
  return `${JSON.stringify(
    {
      gatoVersion: legacy.kitVersion,
      gatoRepo: "https://github.com/webamigos/gatojs.git",
      gatoFormat: legacy.kitFormat,
      ...rest,
    },
    null,
    2,
  )}\n`;
}

async function trackCurrentState(dir: string): Promise<void> {
  await writeFile(join(dir, ".gato/state.json"), await gatoStateFrom(dir));
  await git(dir, ["add", "-f", ".gato/state.json"]);
  await git(dir, ["commit", "-q", "--no-verify", "-m", "current state"]);
}

async function ignoreGatoDirectory(dir: string): Promise<string> {
  const excludes = join(await makeTempDir("gato-excludes-"), "ignore");
  await writeFile(excludes, ".gato/\n");
  await git(dir, ["config", "core.excludesFile", excludes]);
  return excludes;
}

async function editPackageJson(
  dir: string,
  edit: (pkg: Record<string, unknown>) => void,
): Promise<void> {
  const pkg = JSON.parse(await readText(dir, "package.json")) as Record<
    string,
    unknown
  >;
  edit(pkg);
  await writeFile(
    join(dir, "package.json"),
    `${JSON.stringify(pkg, null, 2)}\n`,
  );
}

const gatoScripts = (pkg: Record<string, unknown>) => {
  pkg.scripts = {
    dev: "next dev",
    gato: "node .gato/bin/gato.mjs",
    postinstall: "node .gato/bin/gato.mjs skills link",
  };
};

async function halfMigrated(dir: string): Promise<void> {
  for (const file of REGION_FILES) {
    const content = await readText(dir, file);
    await writeFile(
      join(dir, file),
      content.replaceAll("# wa:", "# gato:").replaceAll("// wa:", "// gato:"),
    );
  }
  await editPackageJson(dir, gatoScripts);
  await writeFile(join(dir, ".gitignore"), ALLOWLIST_GITIGNORE);
}

async function legacyMention(dir: string): Promise<void> {
  await writeFile(join(dir, "NOTES.md"), "Run npm run wa -- generate\n");
}

async function customTarget(
  change: (dir: string) => Promise<void>,
): Promise<string> {
  const dir = join(await makeTempDir("gato-migration-target-"), "source");
  await cp(v2, dir, { recursive: true });
  await change(dir);
  await git(dir, ["add", "-A"]);
  await git(dir, [
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "-q",
    "--no-verify",
    "-m",
    "target",
  ]);
  return dir;
}

describe("the .gato/state.json.bak backup", () => {
  it("is not made by a plain migration", async () => {
    const dir = await makeLegacyProject();
    await runUpdate(dir);
    expect(existsSync(join(dir, ".gato/state.json.bak"))).toBe(false);
  });

  it("is not made when both state files hold the same state", async () => {
    const dir = await makeLegacyProject();
    await trackCurrentState(dir);
    await runUpdate(dir);
    expect(existsSync(join(dir, ".gato/state.json.bak"))).toBe(false);
  });

  it("is kept while .wa/kit.json is removed and the undo line does not name it", async () => {
    const dir = await makeLegacyProject();
    await writeFile(join(dir, ".gato/state.json"), '{"gatoVersion":"0.0.9"}\n');
    expect(await runUpdate(dir)).toEqual({ exitCode: 0 });
    expect(await readText(dir, ".gato/state.json.bak")).toBe(
      '{"gatoVersion":"0.0.9"}\n',
    );
    expect(existsSync(join(dir, ".wa/kit.json"))).toBe(false);
    expect(lines().slice(0, 3)).toEqual([
      MOVE_STEP,
      BACKUP_STEP,
      REGION_STEPS[0],
    ]);
    expect(undoLines()).toEqual([
      "To undo the migration too: rm -f .gato/state.json .gato/bin/gato.mjs && rmdir .gato/bin",
    ]);
  });
});

describe("the undo line names only what this run created under .gato/", () => {
  it("is absent when .gato/state.json and an identical bundle were already there", async () => {
    const dir = await makeLegacyProject();
    await trackCurrentState(dir);
    await mkdir(join(dir, ".gato/bin"), { recursive: true });
    await writeFile(join(dir, ".gato/bin/gato.mjs"), TARGET_BUNDLE);
    expect(await runUpdate(dir)).toEqual({ exitCode: 0 });
    expect(lines()).toContain(UNDO_LINE);
    expect(undoLines()).toEqual([]);
  });

  it("names only the bundle when .gato/state.json was already tracked", async () => {
    const dir = await makeLegacyProject();
    await trackCurrentState(dir);
    await runUpdate(dir);
    expect(undoLines()).toEqual([
      "To undo the migration too: rm -f .gato/bin/gato.mjs && rmdir .gato/bin",
    ]);
  });

  it("removes .gato too when this run created it, and never names a file outside .gato/", async () => {
    const dir = await makeLegacyProject();
    await rm(join(dir, ".gato"), { recursive: true });
    const target = await customTarget(async (source) => {
      await mkdir(join(source, "src/shared/added"), { recursive: true });
      await writeFile(
        join(source, "src/shared/added/added.ts"),
        "export const added = 1;\n",
      );
    });
    expect(await runUpdate(dir, { targetKitDir: target })).toEqual({
      exitCode: 0,
    });
    expect(await readText(dir, "src/shared/added/added.ts")).toBe(
      "export const added = 1;\n",
    );
    expect(undoLines()).toEqual([
      "To undo the migration too: rm -f .gato/state.json .gato/bin/gato.mjs && rmdir .gato/bin .gato",
    ]);
  });
});

describe("leftovers on a successful migration", () => {
  it("lists a project file that still mentions npm run wa, then the undo lines", async () => {
    const dir = await makeLegacyProject(legacyMention);
    expect(await runUpdate(dir)).toEqual({ exitCode: 0 });
    expect(lines().slice(-7)).toEqual([
      LEFTOVERS_HEADER,
      "  NOTES.md",
      UNDO_LINE,
      "To undo the migration too: rm -f .gato/state.json .gato/bin/gato.mjs && rmdir .gato/bin",
      NOTES_LINE,
      "Next steps:",
      INSTALL_LINE,
    ]);
  });

  it("prints the leftovers and the undo lines before npm install, and the summary after it", async () => {
    const dir = await makeLegacyProject(legacyMention);
    runner.mockImplementation(async () => {
      log("NPM");
    });

    expect(await runUpdate(dir, { install: true })).toEqual({ exitCode: 0 });

    expect(lines().slice(-6)).toEqual([
      LEFTOVERS_HEADER,
      "  NOTES.md",
      UNDO_LINE,
      "To undo the migration too: rm -f .gato/state.json .gato/bin/gato.mjs && rmdir .gato/bin",
      "NPM",
      NOTES_LINE,
    ]);
  });

  it("prints no header when nothing mentions the .wa/ layout", async () => {
    const dir = await makeLegacyProject();
    await runUpdate(dir);
    expect(lines()).not.toContain(LEFTOVERS_HEADER);
  });
});

describe("--dry-run lists every migration step", () => {
  it("lists the move, the markers, the scripts, gato-cli and the .gitignore before the plan", async () => {
    const dir = await makeLegacyProject();
    await runUpdate(dir, { dryRun: true });
    const all = lines();
    const beforePlan = all.slice(0, all.indexOf(DRY_HEADER) + 1);
    expect(beforePlan.filter((line) => line !== ADD_CLI_STEP)).toEqual([
      MOVE_STEP,
      ...REGION_STEPS,
      SCRIPTS_STEP,
      GITIGNORE_STEP,
      DRY_HEADER,
    ]);
    expect(beforePlan.filter((line) => line === ADD_CLI_STEP)).toEqual([
      ADD_CLI_STEP,
    ]);
  });

  it("lists the removal of .wa/kit.json and the added gato-cli for a half-migrated project", async () => {
    const dir = await makeLegacyProject(halfMigrated);
    await trackCurrentState(dir);
    await runUpdate(dir, { dryRun: true });
    const all = lines();
    expect(all.slice(0, all.indexOf(DRY_HEADER) + 1)).toEqual([
      DROP_STEP,
      ADD_CLI_STEP,
      DRY_HEADER,
    ]);
  });

  it("lists only the removal of .wa/kit.json when gato-cli is current too", async () => {
    const dir = await makeLegacyProject(async (project) => {
      await halfMigrated(project);
      await editPackageJson(project, (pkg) => {
        pkg.devDependencies = { "gato-cli": "^0.21.0" };
      });
    });
    await trackCurrentState(dir);
    await runUpdate(dir, { dryRun: true });
    const all = lines();
    expect(all.slice(0, all.indexOf(DRY_HEADER) + 1)).toEqual([
      DROP_STEP,
      DRY_HEADER,
    ]);
  });

  it("lists the gato-cli range step when only the range is old", async () => {
    const dir = await makeLegacyProject(async (project) => {
      await editPackageJson(project, (pkg) => {
        gatoScripts(pkg);
        pkg.devDependencies = { "gato-cli": "^0.20.0" };
      });
    });
    await runUpdate(dir, { dryRun: true });
    const all = lines();
    expect(all.slice(0, all.indexOf(DRY_HEADER) + 1)).toEqual([
      MOVE_STEP,
      ...REGION_STEPS,
      SET_CLI_STEP,
      GITIGNORE_STEP,
      DRY_HEADER,
    ]);
  });
});

describe("a half-migrated project still runs the checks after writing", () => {
  it("removes .wa/kit.json, lists leftovers and names the created bundle", async () => {
    const dir = await makeLegacyProject(async (project) => {
      await halfMigrated(project);
      await legacyMention(project);
    });
    await trackCurrentState(dir);
    expect(await runUpdate(dir)).toEqual({ exitCode: 0 });
    expect(existsSync(join(dir, ".wa/kit.json"))).toBe(false);
    expect(lines().slice(-7)).toEqual([
      LEFTOVERS_HEADER,
      "  NOTES.md",
      UNDO_LINE,
      "To undo the migration too: rm -f .gato/bin/gato.mjs && rmdir .gato/bin",
      NOTES_LINE,
      "Next steps:",
      INSTALL_LINE,
    ]);
  });

  it("stops when an excludes file ignores .gato/", async () => {
    const dir = await makeLegacyProject(halfMigrated);
    await trackCurrentState(dir);
    const excludes = join(await makeTempDir("gato-excludes-"), "ignore");
    await writeFile(excludes, ".gato/\n");
    await git(dir, ["config", "core.excludesFile", excludes]);
    const error: unknown = await runUpdate(dir).catch((caught) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(excludes);
  });
});

describe("one real migration step is a migration", () => {
  it("stops when an excludes file ignores .gato/ and the only step removes .wa/kit.json", async () => {
    const dir = await makeLegacyProject(async (project) => {
      await halfMigrated(project);
      await editPackageJson(project, (pkg) => {
        pkg.devDependencies = { "gato-cli": "^0.21.0" };
      });
    });
    await trackCurrentState(dir);
    const excludes = await ignoreGatoDirectory(dir);
    const error: unknown = await runUpdate(dir).catch((caught) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(excludes);
    expect(existsSync(join(dir, ".wa/kit.json"))).toBe(true);
  });
});

describe("M4 edge cases", () => {
  it("writes the new range when only the gato-cli range is old", async () => {
    const dir = await makeLegacyProject(async (project) => {
      await editPackageJson(project, (pkg) => {
        gatoScripts(pkg);
        pkg.devDependencies = { "gato-cli": "^0.20.0" };
      });
    });
    await runUpdate(dir);
    const pkg = JSON.parse(await readText(dir, "package.json")) as {
      devDependencies: Record<string, string>;
    };
    expect(pkg.devDependencies).toEqual({ "gato-cli": "^0.21.0" });
    expect(lines()).toContain(INSTALL_LINE);
  });

  it("leaves the range alone without a running CLI version", async () => {
    const dir = await makeLegacyProject(async (project) => {
      await editPackageJson(project, (pkg) => {
        pkg.devDependencies = { "gato-cli": "^0.20.0" };
      });
    });
    await runUpdate(dir, { cliVersion: undefined });
    const raw = await readText(dir, "package.json");
    expect(raw).not.toContain("undefined");
    expect(
      (JSON.parse(raw) as { devDependencies: Record<string, string> })
        .devDependencies,
    ).toEqual({ "gato-cli": "^0.20.0" });
    expect(lines().some((line) => line.startsWith("Run npm install"))).toBe(
      false,
    );
  });

  it("adds no gato-cli without a running CLI version", async () => {
    const dir = await makeLegacyProject();
    await runUpdate(dir, { cliVersion: undefined });
    expect(
      (
        JSON.parse(await readText(dir, "package.json")) as {
          devDependencies: Record<string, string>;
        }
      ).devDependencies,
    ).toEqual({});
    expect(lines().some((line) => line.startsWith("Run npm install"))).toBe(
      false,
    );
  });

  it("prints no install line for a project without package.json", async () => {
    const dir = await makeLegacyProject(async (project) => {
      await rm(join(project, "package.json"));
    });
    expect(await runUpdate(dir)).toEqual({ exitCode: 0 });
    expect(lines().some((line) => line.startsWith("Run npm install"))).toBe(
      false,
    );
  });
});

describe("refusals before any write", () => {
  it("refuses a .wa/kit.json that links to a file outside the project", async () => {
    const dir = await makeLegacyProject();
    const outside = join(await makeTempDir("gato-outside-"), "kit.json");
    await writeFile(outside, await readFile(join(dir, ".wa/kit.json")));
    await rm(join(dir, ".wa/kit.json"));
    await symlink(outside, join(dir, ".wa/kit.json"));
    await git(dir, ["add", "-A"]);
    await git(dir, ["commit", "-q", "--no-verify", "-m", "link"]);
    const before = await snapshotDir(dir, SNAPSHOT_IGNORE);
    await expect(runUpdate(dir)).rejects.toHaveProperty(
      "message",
      "Path outside the project: .wa/kit.json",
    );
    expect(await snapshotDir(dir, SNAPSHOT_IGNORE)).toEqual(before);
  });

  it("refuses a .wa/kit.json that is a symbolic link inside the project", async () => {
    const dir = await makeLegacyProject(async (project) => {
      await cp(
        join(project, ".wa/kit.json"),
        join(project, "legacy-state.json"),
      );
      await rm(join(project, ".wa/kit.json"));
      await symlink("../legacy-state.json", join(project, ".wa/kit.json"));
    });
    const before = await snapshotDir(dir, SNAPSHOT_IGNORE);
    await expect(runUpdate(dir)).rejects.toHaveProperty(
      "message",
      "Symbolic link on a write path: .wa/kit.json",
    );
    expect(await snapshotDir(dir, SNAPSHOT_IGNORE)).toEqual(before);
  });

  it("refuses a .wa/kit.json with a project module keyed differently from its name", async () => {
    const dir = await makeLegacyProject(async (project) => {
      const state = JSON.parse(
        await readText(project, ".wa/kit.json"),
      ) as Record<string, unknown>;
      state.projectModules = {
        notes: {
          manifest: {
            name: "other",
            version: "0.1.0",
            description: "Notes",
            files: ["src/features/notes/**"],
          },
        },
      };
      await writeFile(
        join(project, ".wa/kit.json"),
        `${JSON.stringify(state, null, 2)}\n`,
      );
    });
    const before = await snapshotDir(dir, SNAPSHOT_IGNORE);
    await expect(runUpdate(dir)).rejects.toHaveProperty(
      "message",
      'projectModules.notes: name "other" does not match the key',
    );
    expect(await snapshotDir(dir, SNAPSHOT_IGNORE)).toEqual(before);
  });
});

describe("the report when the target changes a region file too", () => {
  it("lists every file once, sorted within its action", async () => {
    const dir = await makeLegacyProject();
    const target = await customTarget(async (source) => {
      const env = await readText(source, ".env.example");
      await writeFile(
        join(source, ".env.example"),
        env.replace("ADMIN_EMAIL=\n", "ADMIN_EMAIL=\nLOG_LEVEL=info\n"),
      );
    });
    expect(await runUpdate(dir, { targetKitDir: target })).toEqual({
      exitCode: 0,
    });
    const all = lines();
    expect(
      all.slice(
        all.indexOf("Updating GatoJS 1.0.0 → 2.0.0"),
        all.indexOf(UNDO_LINE),
      ),
    ).toEqual([
      "Updating GatoJS 1.0.0 → 2.0.0",
      "  updated        .claude/settings.json",
      "  merged         .env.example",
      "  merged         docker-compose.yml",
      "  merged         package.json",
      "  merged         prisma/schema/auth.prisma",
      "  merged         prisma/schema/organizations.prisma",
      "  added          .gato/bin/gato.mjs",
      "  removed        .wa/bin/wa.mjs",
    ]);
    expect(await readText(dir, ".env.example")).toBe(
      "DATABASE_URL=postgresql://postgres:postgres@localhost:5432/acme\nBETTER_AUTH_SECRET=change-me-to-a-random-string-of-at-least-32-chars\nADMIN_EMAIL=\nLOG_LEVEL=info\n\n# gato:modules:start\n# demo\nDEMO_TOKEN=acme_demo_\nDEMO_SECRET=demo-secret-example\n# gato:modules:end\n",
    );
  });
});

describe("a plain update of a .gato/ project runs no migration check", () => {
  async function plainProject(
    projectChange?: string,
    devDependencies: Record<string, string> = {},
  ) {
    const kitDir = await makeTaggedKit(async (kit) => {
      await writeFile(
        join(kit, "src/features/auth/module.ts"),
        "export const auth = 'kit';\n",
      );
    });
    const dir = await createProjectFromTag(kitDir, "app", []);
    await writeFile(join(dir, "NOTES.md"), "Run npm run wa -- generate\n");
    if (projectChange !== undefined) {
      await writeFile(join(dir, "src/features/auth/module.ts"), projectChange);
    }
    await editPackageJson(dir, (pkg) => {
      pkg.devDependencies = devDependencies;
    });
    await git(dir, ["add", "-A"]);
    await git(dir, ["commit", "-q", "--no-verify", "-m", "project"]);
    return {
      dir,
      base: await checkoutVersion(kitDir, "0.1.0"),
      target: await checkoutVersion(kitDir, "0.2.0"),
    };
  }

  function plainUpdate(
    setup: { dir: string; base: string; target: string },
    dryRun = false,
  ) {
    return update({
      projectDir: setup.dir,
      version: "0.2.0",
      baseKitDir: setup.base,
      targetKitDir: setup.target,
      dryRun,
      install: false,
      cliVersion: "0.21.0",
      runner,
      log,
    });
  }

  it("is not stopped by an excludes file that ignores .gato/", async () => {
    const setup = await plainProject();
    const excludes = join(await makeTempDir("gato-excludes-"), "ignore");
    await writeFile(excludes, ".gato/\n");
    await git(setup.dir, ["config", "core.excludesFile", excludes]);
    expect(await plainUpdate(setup)).toEqual({ exitCode: 0 });
    expect(undoLines()).toEqual([]);
    expect(existsSync(join(setup.dir, ".gato/state.json.bak"))).toBe(false);
  });

  it("adds gato-cli with a caret on the running version and asks for npm install", async () => {
    const setup = await plainProject();
    expect(await plainUpdate(setup)).toEqual({ exitCode: 0 });
    expect(
      (
        JSON.parse(await readText(setup.dir, "package.json")) as {
          devDependencies: Record<string, string>;
        }
      ).devDependencies,
    ).toEqual({ "gato-cli": "^0.21.0" });
    expect(lines()).toContain(ADD_CLI_STEP);
    expect(lines()).toContain(INSTALL_LINE);
  });

  it("names the added gato-cli once on a dry run and writes nothing", async () => {
    const setup = await plainProject();
    const before = await snapshotDir(setup.dir, SNAPSHOT_IGNORE);
    expect(await plainUpdate(setup, true)).toEqual({ exitCode: 0 });
    expect(lines().filter((line) => line === ADD_CLI_STEP)).toEqual([
      ADD_CLI_STEP,
    ]);
    expect(await snapshotDir(setup.dir, SNAPSHOT_IGNORE)).toEqual(before);
  });

  it("moves a gato-cli range without being stopped by an excludes file that ignores .gato/", async () => {
    const setup = await plainProject(undefined, { "gato-cli": "^0.20.0" });
    await ignoreGatoDirectory(setup.dir);
    expect(await plainUpdate(setup)).toEqual({ exitCode: 0 });
    expect(lines()).toContain(SET_CLI_STEP);
    expect(lines()).toContain(INSTALL_LINE);
    expect(lines()).not.toContain(LEFTOVERS_HEADER);
    expect(undoLines()).toEqual([]);
  });

  it("moves a gato-cli range and prints no leftover list on a conflict", async () => {
    const setup = await plainProject("export const auth = 'project';\n", {
      "gato-cli": "^0.20.0",
    });
    await ignoreGatoDirectory(setup.dir);
    expect(await plainUpdate(setup)).toEqual({ exitCode: 1 });
    expect(lines()).toContain(SET_CLI_STEP);
    expect(lines()).not.toContain(LEFTOVERS_HEADER);
    expect(lines()).not.toContain("  NOTES.md");
    expect(undoLines()).toEqual([]);
  });

  it("merges the added gato-cli with a target that bumps the last dev dependency", async () => {
    const withYaml = (version: string) => async (kit: string) => {
      const path = join(kit, "gato/modules/core.json");
      const manifest = JSON.parse(await readFile(path, "utf8")) as Record<
        string,
        unknown
      >;
      manifest.devDependencies = {
        "@types/node": "^22.0.0",
        vitest: "^4.0.0",
        yaml: version,
      };
      await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`);
    };
    const kitDir = await makeTaggedKit(withYaml("^2.1.0"), withYaml("^2.0.0"));
    const dir = await createProjectFromTag(kitDir, "app", []);
    expect(
      await plainUpdate({
        dir,
        base: await checkoutVersion(kitDir, "0.1.0"),
        target: await checkoutVersion(kitDir, "0.2.0"),
      }),
    ).toEqual({ exitCode: 0 });
    const raw = await readText(dir, "package.json");
    expect(raw).not.toContain("<<<<<<<");
    expect(
      Object.entries(
        (JSON.parse(raw) as { devDependencies: Record<string, string> })
          .devDependencies,
      ),
    ).toEqual([
      ["@types/node", "^22.0.0"],
      ["gato-cli", "^0.21.0"],
      ["vitest", "^4.0.0"],
      ["yaml", "^2.1.0"],
    ]);
  });

  it("prints no leftover list on a conflict", async () => {
    const setup = await plainProject("export const auth = 'project';\n");
    expect(await plainUpdate(setup)).toEqual({ exitCode: 1 });
    expect(lines()).not.toContain(LEFTOVERS_HEADER);
    expect(lines()).not.toContain("  NOTES.md");
    expect(undoLines()).toEqual([]);
  });
});
