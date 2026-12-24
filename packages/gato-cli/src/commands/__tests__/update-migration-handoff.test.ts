import { readdir, readFile, writeFile } from "node:fs/promises";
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
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import {
  checkoutVersion,
  makeLegacyProject,
  makeMigrationSource,
} from "../../__tests__/migration-fixture.js";
import type { UpdateArgs } from "../../args.js";
import { spawnRunner } from "../../process/runner.js";
import type { Runner } from "../../process/runner.js";
import { update, updateFromSource } from "../update.js";

// WHY: every test builds git repositories through several subprocesses and runs a full update;
// on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const SNAPSHOT_IGNORE = [".git", "node_modules"];
const WA_LAYOUT_TARGET_MESSAGE =
  "GatoJS 1.0.0 uses the .wa/ layout; update to 0.60.0 or later";

let source: string;
let v1: string;
let v2: string;
let log: ReturnType<typeof vi.fn<(line: string) => void>>;
let runner: ReturnType<typeof vi.fn<Runner>>;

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
  runner = vi.fn<Runner>(async (command, args, cwd) => {
    if (command === "git") {
      await spawnRunner(command, args, cwd);
    }
  });
});

function lines(): string[] {
  return log.mock.calls.map(([line]) => line);
}

async function setLegacyVersion(dir: string, version: string): Promise<void> {
  const path = join(dir, ".wa/kit.json");
  const legacy = JSON.parse(await readFile(path, "utf8")) as Record<
    string,
    unknown
  >;
  await writeFile(
    path,
    `${JSON.stringify({ ...legacy, kitVersion: version }, null, 2)}\n`,
  );
}

async function setCliRange(dir: string, range: string): Promise<void> {
  const path = join(dir, "package.json");
  const pkg = JSON.parse(await readFile(path, "utf8")) as {
    devDependencies: Record<string, string>;
  };
  pkg.devDependencies["gato-cli"] = range;
  await writeFile(path, `${JSON.stringify(pkg, null, 2)}\n`);
}

async function brokenSelfhostRegion(dir: string): Promise<void> {
  await writeFile(
    join(dir, ".env.selfhost.example"),
    "APP_URL=https://example.com\n# gato:modules:start\nDEMO_TOKEN=x\n",
  );
}

describe("update without --from-source to a tag with the .wa/ layout", () => {
  async function runFromSource(dir: string, tmpRoot: string) {
    const args: UpdateArgs = {
      version: "1.0.0",
      kit: source,
      fromKit: null,
      dryRun: false,
      install: false,
    };
    return updateFromSource({
      projectDir: dir,
      args,
      envSource: undefined,
      bundleKitDir: await makeTempDir("gato-handoff-bundle-"),
      runner,
      log,
      tmpRoot,
      cliVersion: "0.21.0",
    });
  }

  it("stops with the 9.4 message before handing off to the clone", async () => {
    const dir = await makeLegacyProject((project) =>
      setLegacyVersion(project, "0.9.0"),
    );
    const tmpRoot = await makeTempDir("gato-handoff-root-");
    await expect(runFromSource(dir, tmpRoot)).rejects.toHaveProperty(
      "message",
      WA_LAYOUT_TARGET_MESSAGE,
    );
  });

  it("spawns no process other than git", async () => {
    const dir = await makeLegacyProject((project) =>
      setLegacyVersion(project, "0.9.0"),
    );
    const tmpRoot = await makeTempDir("gato-handoff-root-");
    await runFromSource(dir, tmpRoot).catch(() => undefined);
    expect(runner.mock.calls.map(([command]) => command)).not.toContain("node");
    expect(runner.mock.calls.every(([command]) => command === "git")).toBe(
      true,
    );
  });

  it("leaves the project byte for byte as it was", async () => {
    const dir = await makeLegacyProject((project) =>
      setLegacyVersion(project, "0.9.0"),
    );
    const before = await snapshotDir(dir, SNAPSHOT_IGNORE);
    const tmpRoot = await makeTempDir("gato-handoff-root-");
    await runFromSource(dir, tmpRoot).catch(() => undefined);
    expect(await snapshotDir(dir, SNAPSHOT_IGNORE)).toEqual(before);
  });

  it("removes the temporary clone", async () => {
    const dir = await makeLegacyProject((project) =>
      setLegacyVersion(project, "0.9.0"),
    );
    const tmpRoot = await makeTempDir("gato-handoff-root-");
    await runFromSource(dir, tmpRoot).catch(() => undefined);
    expect(await readdir(tmpRoot)).toEqual([]);
  });

  it("prints nothing before stopping", async () => {
    const dir = await makeLegacyProject((project) =>
      setLegacyVersion(project, "0.9.0"),
    );
    const tmpRoot = await makeTempDir("gato-handoff-root-");
    await runFromSource(dir, tmpRoot).catch(() => undefined);
    expect(lines()).toEqual([]);
  });
});

describe("generate failing after a migration wrote files", () => {
  function runUpdate(dir: string, install: boolean) {
    return update({
      projectDir: dir,
      version: "2.0.0",
      baseKitDir: v1,
      targetKitDir: v2,
      dryRun: false,
      install,
      cliVersion: "0.21.0",
      runner,
      log,
    });
  }

  it("keeps the leftovers, both undo lines and the npm install line in the error", async () => {
    const dir = await makeLegacyProject(async (project) => {
      await brokenSelfhostRegion(project);
      await writeFile(
        join(project, "NOTES.md"),
        "Run npm run wa -- generate\n",
      );
      await setCliRange(project, "^0.20.0");
    });
    await expect(runUpdate(dir, false)).rejects.toHaveProperty(
      "message",
      [
        "Updated to GatoJS 2.0.0, but generate failed. Run: npm install, then npm run gato -- generate",
        "These files still mention the .wa/ layout; update them by hand:",
        "  NOTES.md",
        "To undo the whole update: git restore . && git clean -fd",
        "To undo the migration too: rm -f .gato/state.json .gato/bin/gato.mjs && rmdir .gato/bin",
        "Run npm install: package.json now asks for gato-cli ^0.21.0 and package-lock.json does not yet",
      ].join("\n"),
    );
  });

  it("keeps the generate error as the cause", async () => {
    const dir = await makeLegacyProject(brokenSelfhostRegion);
    const error: unknown = await runUpdate(dir, false).catch(
      (caught: unknown) => caught,
    );
    expect((error as Error).cause).toMatchObject({
      message: ".env.selfhost.example: malformed region gato:modules",
    });
  });

  it("names the added gato-cli in the npm install line of the error", async () => {
    const dir = await makeLegacyProject(brokenSelfhostRegion);
    await expect(runUpdate(dir, false)).rejects.toHaveProperty(
      "message",
      [
        "Updated to GatoJS 2.0.0, but generate failed. Run: npm install, then npm run gato -- generate",
        "To undo the whole update: git restore . && git clean -fd",
        "To undo the migration too: rm -f .gato/state.json .gato/bin/gato.mjs && rmdir .gato/bin",
        "Run npm install: package.json now asks for gato-cli ^0.21.0 and package-lock.json does not yet",
      ].join("\n"),
    );
  });

  it("has only the undo lines without leftovers or a changed range, and runs no npm install", async () => {
    const dir = await makeLegacyProject(async (project) => {
      await brokenSelfhostRegion(project);
      await setCliRange(project, "^0.21.0");
    });
    await expect(runUpdate(dir, true)).rejects.toHaveProperty(
      "message",
      [
        "Updated to GatoJS 2.0.0, but generate failed. Run: npm install, then npm run gato -- generate",
        "To undo the whole update: git restore . && git clean -fd",
        "To undo the migration too: rm -f .gato/state.json .gato/bin/gato.mjs && rmdir .gato/bin",
      ].join("\n"),
    );
    expect(runner).not.toHaveBeenCalledWith("npm", ["install"], dir);
  });

  it("omits the npm install line when the range already covers the running CLI", async () => {
    const dir = await makeLegacyProject(async (project) => {
      await brokenSelfhostRegion(project);
      await setCliRange(project, "^0.21.0");
    });
    await expect(runUpdate(dir, false)).rejects.toHaveProperty(
      "message",
      [
        "Updated to GatoJS 2.0.0, but generate failed. Run: npm install, then npm run gato -- generate",
        "To undo the whole update: git restore . && git clean -fd",
        "To undo the migration too: rm -f .gato/state.json .gato/bin/gato.mjs && rmdir .gato/bin",
      ].join("\n"),
    );
  });
});
