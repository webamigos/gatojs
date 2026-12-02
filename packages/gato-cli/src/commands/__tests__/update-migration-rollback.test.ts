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
import { removeTempDirs, snapshotDir } from "../../__tests__/helpers.js";
import {
  checkoutVersion,
  makeLegacyProject,
  makeMigrationSource,
} from "../../__tests__/migration-fixture.js";
import type { Runner } from "../../process/runner.js";
import { update } from "../update.js";

// WHY: every test builds git repositories through several subprocesses and runs a full update;
// on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const failures = vi.hoisted(() => ({
  halfWritePath: null as string | null,
  afterLegacyGoneIn: null as string | null,
}));

vi.mock("node:fs/promises", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:fs/promises")>();
  const { existsSync: exists } =
    await vi.importActual<typeof import("node:fs")>("node:fs");
  const { join: joinPath } =
    await vi.importActual<typeof import("node:path")>("node:path");
  function failAfterLegacyGone(path: unknown): void {
    const projectDir = failures.afterLegacyGoneIn;
    if (
      projectDir !== null &&
      typeof path === "string" &&
      path.startsWith(projectDir) &&
      !exists(joinPath(projectDir, ".wa/kit.json"))
    ) {
      failures.afterLegacyGoneIn = null;
      throw Object.assign(new Error("zasób zajęty"), { code: "EBUSY" });
    }
  }
  return {
    ...original,
    writeFile: async (
      ...args: Parameters<typeof original.writeFile>
    ): Promise<void> => {
      const [path, data] = args;
      if (typeof path === "string" && path === failures.halfWritePath) {
        failures.halfWritePath = null;
        const text = String(data);
        await original.writeFile(path, text.slice(0, text.length / 2));
        throw Object.assign(new Error("brak miejsca na dysku"), {
          code: "ENOSPC",
        });
      }
      failAfterLegacyGone(path);
      return original.writeFile(...args);
    },
    rm: async (...args: Parameters<typeof original.rm>): Promise<void> => {
      failAfterLegacyGone(args[0]);
      return original.rm(...args);
    },
    unlink: async (
      ...args: Parameters<typeof original.unlink>
    ): Promise<void> => {
      failAfterLegacyGone(args[0]);
      return original.unlink(...args);
    },
    rmdir: async (
      ...args: Parameters<typeof original.rmdir>
    ): Promise<void> => {
      failAfterLegacyGone(args[0]);
      return original.rmdir(...args);
    },
    rename: async (
      ...args: Parameters<typeof original.rename>
    ): Promise<void> => {
      failAfterLegacyGone(args[0]);
      return original.rename(...args);
    },
    mkdir: async (
      ...args: Parameters<typeof original.mkdir>
    ): Promise<string | undefined> => {
      failAfterLegacyGone(args[0]);
      return original.mkdir(...args);
    },
  };
});

const SNAPSHOT_IGNORE = [".git", "node_modules"];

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
  failures.halfWritePath = null;
  failures.afterLegacyGoneIn = null;
});

function runUpdate(projectDir: string) {
  return update({
    projectDir,
    version: "2.0.0",
    baseKitDir: v1,
    targetKitDir: v2,
    dryRun: false,
    install: false,
    cliVersion: "0.21.0",
    runner,
    log,
  });
}

describe("a failure during the migrating update", () => {
  it("restores .wa/kit.json byte for byte and removes the new .gato/state.json after a half-written state", async () => {
    const dir = await makeLegacyProject();
    const legacy = await readFile(join(dir, ".wa/kit.json"));
    const before = await snapshotDir(dir, SNAPSHOT_IGNORE);
    failures.halfWritePath = join(dir, ".gato/state.json");
    const error: unknown = await runUpdate(dir).catch((caught) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("brak miejsca na dysku");
    expect((await readFile(join(dir, ".wa/kit.json"))).equals(legacy)).toBe(
      true,
    );
    expect(existsSync(join(dir, ".gato/state.json"))).toBe(false);
    expect(await snapshotDir(dir, SNAPSHOT_IGNORE)).toEqual(before);
  });

  it("restores .wa/kit.json byte for byte when a step fails after it was removed", async () => {
    const dir = await makeLegacyProject();
    const legacy = await readFile(join(dir, ".wa/kit.json"));
    const before = await snapshotDir(dir, SNAPSHOT_IGNORE);
    failures.afterLegacyGoneIn = dir;
    const error: unknown = await runUpdate(dir).catch((caught) => caught);
    expect(failures.afterLegacyGoneIn).toBeNull();
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("zasób zajęty");
    expect((await readFile(join(dir, ".wa/kit.json"))).equals(legacy)).toBe(
      true,
    );
    expect(existsSync(join(dir, ".gato/state.json"))).toBe(false);
    expect(await snapshotDir(dir, SNAPSHOT_IGNORE)).toEqual(before);
  });
});
