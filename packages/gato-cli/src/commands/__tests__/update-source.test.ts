import { execFile } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createProjectFromTag,
  IGNORE,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import type { UpdateArgs } from "../../args.js";
import { cloneSourceVersion } from "../../source/fetch.js";
import { spawnRunner } from "../../process/runner.js";
import type { Runner } from "../../process/runner.js";
import { updateFromSource } from "../update.js";

// WHY: tests spawn git or build projects through subprocesses; on a loaded runner that passes the default 5 s,
// so this file raises its own limit instead of the global one.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const exec = promisify(execFile);

const AUTH_MODULE = "src/features/auth/module.ts";
const UPDATED_AUTH = 'export default { key: "auth", version: "v0.2.0" };\n';

let kitDir: string;
let dir: string;
let tmpRoot: string;
let runner: ReturnType<typeof vi.fn<Runner>>;
let log: ReturnType<typeof vi.fn<(line: string) => void>>;

beforeEach(async () => {
  kitDir = await makeTaggedKit(async (kit) => {
    await writeFile(join(kit, AUTH_MODULE), UPDATED_AUTH);
  });
  dir = await createProjectFromTag(kitDir, "app", []);
  tmpRoot = await makeTempDir("wa-kit-update-root-");
  log = vi.fn<(line: string) => void>();
  runner = vi.fn<Runner>(async (command, args, cwd) => {
    if (command === "git") {
      await spawnRunner(command, args, cwd);
    }
  });
});

afterEach(async () => {
  await removeTempDirs();
});

function args(overrides: Partial<UpdateArgs> = {}): UpdateArgs {
  return {
    version: "0.2.0",
    kit: kitDir,
    fromKit: null,
    dryRun: false,
    install: false,
    ...overrides,
  };
}

function run(
  overrides: Partial<UpdateArgs> = {},
  options: {
    bundleKitDir?: string;
    envSource?: string;
    afterUpdate?: () => Promise<void>;
  } = {},
) {
  return updateFromSource({
    projectDir: dir,
    args: args(overrides),
    envSource: options.envSource,
    bundleKitDir: options.bundleKitDir ?? dir,
    runner,
    log,
    tmpRoot,
    afterUpdate: options.afterUpdate,
  });
}

async function cloneTag(version: string): Promise<string> {
  return cloneSourceVersion({
    source: kitDir,
    version,
    runner: spawnRunner,
    tmpDir: await makeTempDir("wa-kit-tag-"),
    name: "kit",
  });
}

async function setKitVersion(kit: string, version: string): Promise<void> {
  const path = join(kit, "gato", "gato.json");
  const config = JSON.parse(await readFile(path, "utf8")) as Record<
    string,
    unknown
  >;
  await writeFile(path, JSON.stringify({ ...config, version }, null, 2));
}

function callsOf(command: string) {
  return runner.mock.calls.filter(([name]) => name === command);
}

function clonePathOf(call: Parameters<Runner>): string {
  return call[1][call[1].length - 1] as string;
}

async function readAuth(): Promise<string> {
  return readFile(join(dir, AUTH_MODULE), "utf8");
}

describe("updateFromSource — bundel projektu", () => {
  it("klonuje v0.2.0 do katalogu gato-update-* i przekazuje pracę bundlowi klonu z --from-source i --source, w katalogu projektu", async () => {
    const result = await run({ install: true });
    expect(result).toEqual({ exitCode: 0 });
    expect(runner).toHaveBeenCalledTimes(2);
    const [clone, node] = runner.mock.calls;
    expect(clone?.[0]).toBe("git");
    expect(clone?.[1].slice(0, 8)).toEqual([
      "-c",
      "advice.detachedHead=false",
      "clone",
      "--branch",
      "v0.2.0",
      "--quiet",
      "--",
      kitDir,
    ]);
    const clonePath = clonePathOf(clone as Parameters<Runner>);
    expect(clonePath.startsWith(`${tmpRoot}/gato-update-`)).toBe(true);
    expect(clonePath).toMatch(/\/gato-update-[^/]+\/target$/);
    expect(node).toEqual([
      "node",
      [
        join(clonePath, ".gato/bin/gato.mjs"),
        "update",
        "0.2.0",
        "--from-source",
        clonePath,
        "--source",
        kitDir,
      ],
      dir,
    ]);
  });

  it("z --dry-run --no-install przekazuje obie flagi procesowi potomnemu", async () => {
    await run({ dryRun: true, install: false });
    const [clone] = callsOf("git");
    const clonePath = clonePathOf(clone as Parameters<Runner>);
    expect(callsOf("node")).toEqual([
      [
        "node",
        [
          join(clonePath, ".gato/bin/gato.mjs"),
          "update",
          "0.2.0",
          "--from-source",
          clonePath,
          "--source",
          kitDir,
          "--dry-run",
          "--no-install",
        ],
        dir,
      ],
    ]);
  });

  it("samo --dry-run przekazuje --dry-run bez --no-install", async () => {
    await run({ dryRun: true, install: true });
    const [clone] = callsOf("git");
    const clonePath = clonePathOf(clone as Parameters<Runner>);
    expect(callsOf("node")[0]?.[1]).toEqual([
      join(clonePath, ".gato/bin/gato.mjs"),
      "update",
      "0.2.0",
      "--from-source",
      clonePath,
      "--source",
      kitDir,
      "--dry-run",
    ]);
  });

  it("samo --no-install przekazuje --no-install bez --dry-run", async () => {
    await run({ dryRun: false, install: false });
    const [clone] = callsOf("git");
    const clonePath = clonePathOf(clone as Parameters<Runner>);
    expect(callsOf("node")[0]?.[1]).toEqual([
      join(clonePath, ".gato/bin/gato.mjs"),
      "update",
      "0.2.0",
      "--from-source",
      clonePath,
      "--source",
      kitDir,
      "--no-install",
    ]);
  });

  it("bez --source źródłem jest GATO_SOURCE i to ono trafia do --source procesu potomnego", async () => {
    await run({ kit: null, install: true }, { envSource: kitDir });
    const [clone] = callsOf("git");
    expect(clone?.[1][7]).toBe(kitDir);
    const clonePath = clonePathOf(clone as Parameters<Runner>);
    expect(callsOf("node")[0]?.[1]).toEqual([
      join(clonePath, ".gato/bin/gato.mjs"),
      "update",
      "0.2.0",
      "--from-source",
      clonePath,
      "--source",
      kitDir,
    ]);
  });

  it("katalog gato-update-* znika po udanej delegacji, a projekt zostaje bez zmian", async () => {
    const before = await snapshotDir(dir, IGNORE);
    await run();
    expect(await readdir(tmpRoot)).toEqual([]);
    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
  });

  it("błąd procesu potomnego daje exitCode 1 bez dodatkowych linii logu i usuwa katalog tymczasowy", async () => {
    runner.mockImplementation(async (command, commandArgs, cwd) => {
      if (command === "git") {
        await spawnRunner(command, commandArgs, cwd);
        return;
      }
      throw new Error("node exited with code 1");
    });
    const result = await run();
    expect(result).toEqual({ exitCode: 1 });
    expect(callsOf("node")).toHaveLength(1);
    expect(log).not.toHaveBeenCalled();
    expect(await readdir(tmpRoot)).toEqual([]);
  });

  it("błąd uruchomienia node (ENOENT) rzuca błąd z wersją, komunikatem i przyczyną oraz usuwa katalog tymczasowy", async () => {
    const spawnError = Object.assign(new Error("spawn node ENOENT"), {
      code: "ENOENT",
    });
    runner.mockImplementation(async (command, commandArgs, cwd) => {
      if (command === "git") {
        await spawnRunner(command, commandArgs, cwd);
        return;
      }
      throw spawnError;
    });
    const result = run();
    await expect(result).rejects.toThrow(
      "Could not run the bundle of GatoJS 0.2.0: spawn node ENOENT",
    );
    await expect(result).rejects.toMatchObject({ cause: spawnError });
    expect(callsOf("node")).toHaveLength(1);
    expect(await readdir(tmpRoot)).toEqual([]);
  });

  it("bundleKitDir z katalogiem kit/ bez gato/gato.json jest bundlem projektu i deleguje do node z --from-source", async () => {
    const bundleDir = await makeTempDir("wa-kit-bundle-");
    await mkdir(join(bundleDir, "kit"));
    await writeFile(join(bundleDir, "kit", "README.md"), "inny plik\n");
    const result = await run({}, { bundleKitDir: bundleDir });
    expect(result).toEqual({ exitCode: 0 });
    const nodeCalls = callsOf("node");
    expect(nodeCalls).toHaveLength(1);
    expect(nodeCalls[0]?.[1]).toContain("--from-source");
  });
});

describe("updateFromSource — kontrole przed klonem", () => {
  it("brudne drzewo kończy się błędem, zanim runner zostanie wywołany", async () => {
    await writeFile(join(dir, "notes.txt"), "roboczy\n");
    await expect(run()).rejects.toThrow(
      "Uncommitted changes in the project; commit or stash them before updating",
    );
    expect(runner).not.toHaveBeenCalled();
    expect(await readdir(tmpRoot)).toEqual([]);
  });

  it("brudne drzewo przy --dry-run nie blokuje delegacji", async () => {
    await writeFile(join(dir, "notes.txt"), "roboczy\n");
    const result = await run({ dryRun: true });
    expect(result).toEqual({ exitCode: 0 });
    expect(callsOf("node")).toHaveLength(1);
  });

  it("ta sama wersja kończy się kodem 0 bez klonowania i bez delegacji", async () => {
    const result = await run({ version: "0.1.0" });
    expect(result).toEqual({ exitCode: 0 });
    expect(log).toHaveBeenCalledWith("Project is already on GatoJS 0.1.0");
    expect(runner).not.toHaveBeenCalled();
    expect(await readdir(tmpRoot)).toEqual([]);
  });

  it("starsza wersja docelowa kończy się błędem bez wywołania runnera", async () => {
    await expect(run({ version: "0.0.9" })).rejects.toThrow(
      "Project has GatoJS 0.1.0, newer than 0.0.9; update does not downgrade",
    );
    expect(runner).not.toHaveBeenCalled();
  });
});

describe("updateFromSource — bundel z klonu kitu", () => {
  it("bundel z wa-kit 0.3.0 przy update 0.2.0 kończy się błędem, bez node, projekt bez zmian, katalog tymczasowy usunięty", async () => {
    const bundleKit = await cloneTag("0.2.0");
    await setKitVersion(bundleKit, "0.3.0");
    const before = await snapshotDir(dir, IGNORE);
    await expect(run({}, { bundleKitDir: bundleKit })).rejects.toThrow(
      "The bundle comes from GatoJS 0.3.0, but the update targets 0.2.0",
    );
    expect(callsOf("node")).toEqual([]);
    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
    expect(await readdir(tmpRoot)).toEqual([]);
  });

  it("bundel z wa-kit 0.2.0 aktualizuje projekt w procesie, bez node", async () => {
    const bundleKit = await cloneTag("0.2.0");
    const result = await run({}, { bundleKitDir: bundleKit });
    expect(result).toEqual({ exitCode: 0 });
    expect(callsOf("node")).toEqual([]);
    expect(await readAuth()).toBe(UPDATED_AUTH);
    expect(await readdir(tmpRoot)).toEqual([]);
    const clones = callsOf("git").map((call) => [
      call[1][4],
      clonePathOf(call),
    ]);
    expect(clones).toHaveLength(2);
    expect(clones).toEqual(
      expect.arrayContaining([
        ["v0.1.0", expect.stringMatching(/\/gato-update-[^/]+\/base$/)],
        ["v0.2.0", expect.stringMatching(/\/gato-update-[^/]+\/target$/)],
      ]),
    );
  });
});

describe("updateFromSource — --from-source", () => {
  it("z prawdziwym klonem 0.2.0 aktualizuje pliki w procesie, bez node, i sprząta katalog tymczasowy", async () => {
    const fromKit = await cloneTag("0.2.0");
    const result = await run({ fromKit }, { bundleKitDir: fromKit });
    expect(result).toEqual({ exitCode: 0 });
    expect(callsOf("node")).toEqual([]);
    expect(await readAuth()).toBe(UPDATED_AUTH);
    const { stdout } = await exec("git", ["status", "--porcelain"], {
      cwd: dir,
    });
    expect(stdout).toContain(AUTH_MODULE);
    expect(await readdir(tmpRoot)).toEqual([]);
  });

  it("klon wskazany przez --from-source w innej wersji niż docelowa kończy się błędem bez zmian w projekcie", async () => {
    const fromKit = await cloneTag("0.1.0");
    const before = await snapshotDir(dir, IGNORE);
    await expect(run({ fromKit }, { bundleKitDir: fromKit })).rejects.toThrow(
      /0\.1\.0.*0\.2\.0/,
    );
    expect(callsOf("node")).toEqual([]);
    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
    expect(await readdir(tmpRoot)).toEqual([]);
  });

  it("--from-source z klonem 0.2.0 i bundlem z wa-kit 0.1.0: wersji bundla nie sprawdza, aktualizuje w procesie bez node", async () => {
    const fromKit = await cloneTag("0.2.0");
    const bundleKit = await cloneTag("0.1.0");
    const result = await run({ fromKit }, { bundleKitDir: bundleKit });
    expect(result).toEqual({ exitCode: 0 });
    expect(callsOf("node")).toEqual([]);
    expect(await readAuth()).toBe(UPDATED_AUTH);
    expect(await readdir(tmpRoot)).toEqual([]);
  });

  it("--from-source z --dry-run nie zmienia projektu i nie woła node", async () => {
    const fromKit = await cloneTag("0.2.0");
    const before = await snapshotDir(dir, IGNORE);
    const result = await run(
      { fromKit, dryRun: true },
      { bundleKitDir: fromKit },
    );
    expect(result).toEqual({ exitCode: 0 });
    expect(callsOf("node")).toEqual([]);
    expect(await snapshotDir(dir, IGNORE)).toEqual(before);
    expect(await readdir(tmpRoot)).toEqual([]);
  });
});

describe("updateFromSource — afterUpdate", () => {
  let authWhenCalled: string[];
  let afterUpdate: ReturnType<typeof vi.fn<() => Promise<void>>>;

  beforeEach(() => {
    authWhenCalled = [];
    afterUpdate = vi.fn<() => Promise<void>>(async () => {
      authWhenCalled.push(await readAuth());
    });
  });

  it("runs once after an update done by the bundle of the target version", async () => {
    const bundleKitDir = await cloneTag("0.2.0");
    expect(await run({}, { bundleKitDir, afterUpdate })).toEqual({
      exitCode: 0,
    });
    expect(authWhenCalled).toEqual([UPDATED_AUTH]);
  });

  it("runs once after an update with --from-source", async () => {
    const fromKit = await cloneTag("0.2.0");
    expect(
      await run({ fromKit }, { bundleKitDir: fromKit, afterUpdate }),
    ).toEqual({ exitCode: 0 });
    expect(authWhenCalled).toEqual([UPDATED_AUTH]);
  });

  it("runs once after an update that ended with conflicts and keeps exit code 1", async () => {
    await writeFile(join(dir, AUTH_MODULE), "export default { mine: true };\n");
    await exec("git", ["commit", "-qam", "mine", "--no-verify"], { cwd: dir });
    const fromKit = await cloneTag("0.2.0");
    expect(
      await run({ fromKit }, { bundleKitDir: fromKit, afterUpdate }),
    ).toEqual({ exitCode: 1 });
    expect(authWhenCalled).toHaveLength(1);
    expect(authWhenCalled[0]).toContain("<<<<<<<");
  });

  it("does not run after a dry run with --from-source", async () => {
    const fromKit = await cloneTag("0.2.0");
    expect(
      await run(
        { fromKit, dryRun: true },
        { bundleKitDir: fromKit, afterUpdate },
      ),
    ).toEqual({ exitCode: 0 });
    expect(afterUpdate).not.toHaveBeenCalled();
  });

  it("does not run after a handover to the target bundle", async () => {
    expect(await run({}, { afterUpdate })).toEqual({ exitCode: 0 });
    expect(callsOf("node")).toHaveLength(1);
    expect(afterUpdate).not.toHaveBeenCalled();
  });

  it("does not run when the target bundle fails after a handover", async () => {
    runner.mockImplementation(async (command, commandArgs, cwd) => {
      if (command !== "git") throw new Error("node exited with code 1");
      await spawnRunner(command, commandArgs, cwd);
    });
    expect(await run({}, { afterUpdate })).toEqual({ exitCode: 1 });
    expect(afterUpdate).not.toHaveBeenCalled();
  });

  it("does not run when the update throws", async () => {
    const fromKit = await cloneTag("0.1.0");
    await expect(
      run({ fromKit }, { bundleKitDir: fromKit, afterUpdate }),
    ).rejects.toThrow(/0\.1\.0.*0\.2\.0/);
    expect(afterUpdate).not.toHaveBeenCalled();
  });
});
