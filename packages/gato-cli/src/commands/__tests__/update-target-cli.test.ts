import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createProjectFromTag,
  makeTaggedKit,
  removeTempDirs,
} from "../../__tests__/helpers.js";
import {
  checkoutVersion,
  commitAll,
} from "../../__tests__/migration-fixture.js";
import type { Runner } from "../../process/runner.js";
import { update } from "../update.js";

// WHY: every test builds git repositories through several subprocesses and runs a full update;
// on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const INSTALL_TARGET =
  "Run npm install: package.json now asks for gato-cli ^0.43.0 and package-lock.json does not yet";
const INSTALL_RUNNING =
  "Run npm install: package.json now asks for gato-cli ^0.42.0 and package-lock.json does not yet";
const TARGET_0_43 = '{ "name": "gato-cli", "version": "0.43.0" }\n';
const TARGET_0_41 = '{ "name": "gato-cli", "version": "0.41.0" }\n';

let log: ReturnType<typeof vi.fn<(line: string) => void>>;
let runner: ReturnType<typeof vi.fn<Runner>>;

beforeEach(() => {
  log = vi.fn<(line: string) => void>();
  runner = vi.fn<Runner>(async () => {});
});

afterAll(removeTempDirs);

function linesWith(text: string): string[] {
  return log.mock.calls.map(([line]) => line).filter((l) => l.includes(text));
}

async function rangeOf(dir: string): Promise<string | undefined> {
  const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8")) as {
    devDependencies?: Record<string, string>;
  };
  return pkg.devDependencies?.["gato-cli"];
}

async function updated(input: {
  range: string | null;
  targetCli: string | null;
  running?: string | undefined;
  dryRun?: boolean;
  install?: boolean;
}): Promise<string> {
  const kitDir = await makeTaggedKit(async (kit) => {
    await writeFile(
      join(kit, "src/features/auth/module.ts"),
      "export const auth = 'kit';\n",
    );
    if (input.targetCli !== null) {
      await mkdir(join(kit, "packages/gato-cli"), { recursive: true });
      await writeFile(
        join(kit, "packages/gato-cli/package.json"),
        input.targetCli,
      );
    }
  });
  const dir = await createProjectFromTag(kitDir, "app", []);
  if (input.range !== null) {
    const path = join(dir, "package.json");
    const pkg = JSON.parse(await readFile(path, "utf8")) as {
      devDependencies?: Record<string, string>;
    };
    pkg.devDependencies = { ...pkg.devDependencies, "gato-cli": input.range };
    await writeFile(path, `${JSON.stringify(pkg, null, 2)}\n`);
    await commitAll(dir, "project");
  }
  const outcome = await update({
    projectDir: dir,
    version: "0.2.0",
    baseKitDir: await checkoutVersion(kitDir, "0.1.0"),
    targetKitDir: await checkoutVersion(kitDir, "0.2.0"),
    dryRun: input.dryRun ?? false,
    install: input.install ?? false,
    cliVersion: "running" in input ? input.running : "0.42.0",
    runner,
    log,
  });
  expect(outcome).toEqual({ exitCode: 0 });
  return dir;
}

describe("update to a GatoJS version with a newer gato-cli than the running one", () => {
  it.each(["^0.42.0", "^0.40.0", "*"])(
    "raises the range %s to the version of the target and asks for npm install",
    async (range) => {
      const dir = await updated({ range, targetCli: TARGET_0_43 });

      expect(await rangeOf(dir)).toBe("^0.43.0");
      expect(linesWith("migrate: set gato-cli")).toEqual([
        "migrate: set gato-cli to ^0.43.0 in package.json",
      ]);
      expect(linesWith("Run npm install")).toEqual([INSTALL_TARGET]);
    },
  );

  it("adds a missing gato-cli with the version of the target", async () => {
    const dir = await updated({ range: null, targetCli: TARGET_0_43 });

    expect(await rangeOf(dir)).toBe("^0.43.0");
    expect(linesWith("Run npm install")).toEqual([INSTALL_TARGET]);
  });

  it("runs npm install itself after it raised the range", async () => {
    const dir = await updated({
      range: "^0.42.0",
      targetCli: TARGET_0_43,
      install: true,
    });

    expect(await rangeOf(dir)).toBe("^0.43.0");
    expect(runner.mock.calls).toEqual([["npm", ["install"], dir]]);
    expect(linesWith("Run npm install")).toEqual([]);
  });

  it("names the new range on a dry run and writes nothing", async () => {
    const dir = await updated({
      range: "^0.42.0",
      targetCli: TARGET_0_43,
      dryRun: true,
    });

    expect(await rangeOf(dir)).toBe("^0.42.0");
    expect(linesWith("migrate: set gato-cli")).toEqual([
      "migrate: set gato-cli to ^0.43.0 in package.json",
    ]);
  });

  it.each(["^0.43.0", "file:../gato-cli.tgz"])(
    "leaves the range %s and asks for no npm install",
    async (range) => {
      const dir = await updated({ range, targetCli: TARGET_0_43 });

      expect(await rangeOf(dir)).toBe(range);
      expect(linesWith("Run npm install")).toEqual([]);
    },
  );

  it("leaves the range when the version of the running CLI is not known", async () => {
    const dir = await updated({
      range: "^0.42.0",
      targetCli: TARGET_0_43,
      running: undefined,
    });

    expect(await rangeOf(dir)).toBe("^0.42.0");
  });
});

describe("update to a GatoJS version without a newer gato-cli", () => {
  it.each([
    ["has an older one", TARGET_0_41],
    ["has no file of the CLI", null],
    ["has a version that is not x.y.z", '{ "version": "next" }\n'],
    ["has a file that is not JSON", "<<<<<<< ours\n"],
  ])(
    "uses the running version when the target %s",
    async (_name, targetCli) => {
      const dir = await updated({ range: "^0.40.0", targetCli });

      expect(await rangeOf(dir)).toBe("^0.42.0");
      expect(linesWith("Run npm install")).toEqual([INSTALL_RUNNING]);
    },
  );

  it("does not lower a range that allows the running version", async () => {
    const dir = await updated({ range: "^0.42.0", targetCli: TARGET_0_41 });

    expect(await rangeOf(dir)).toBe("^0.42.0");
    expect(linesWith("Run npm install")).toEqual([]);
  });
});
