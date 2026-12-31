import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import type { ModuleManifest } from "../../manifest/schema.js";
import { writeState } from "../../manifest/state.js";
import { doctorFlags } from "../doctor.js";

const PROJECTS_LINE =
  "flags: projects.old in src/features/projects/flags.ts was due for removal on 2026-12-30. Remove the flag and its old code, or give it a later removeBy.";
const BILLING_LINE =
  "flags: billing.old in src/features/billing/flags.ts was due for removal on 2026-12-30. Remove the flag and its old code, or give it a later removeBy.";

let dir: string;

beforeEach(async () => {
  dir = await makeTempDir();
});

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

function moduleEntry(name: string) {
  const manifest: ModuleManifest = {
    name,
    version: "0.1.0",
    description: name,
    requires: [],
    files: [],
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
  return { version: "0.1.0", manifest, files: {} };
}

async function projectWith(...modules: string[]): Promise<void> {
  await writeState(dir, {
    kitVersion: "0.1.0",
    kitRepo: "https://github.com/webamigos/wa-kit.git",
    kitFormat: 13,
    project: { name: "App", slug: "app" },
    locales: ["en"],
    defaultLocale: "en",
    modules: Object.fromEntries(
      modules.map((name) => [name, moduleEntry(name)]),
    ),
    projectModules: {},
    ejected: {},
  });
}

async function putFlag(path: string, key: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(
    join(dir, path),
    `export const flags = [defineFlag({ key: "${key}", label: { en: "Old" }, default: false, removeBy: "2026-12-30" })];\n`,
  );
}

async function linesOn(today?: string): Promise<string[]> {
  const lines: string[] = [];
  await doctorFlags({
    projectDir: dir,
    log: (line) => lines.push(line),
    ...(today === undefined ? {} : { today }),
  });
  return lines;
}

describe("doctorFlags", () => {
  it("reads flags.ts of each feature in the order of the names", async () => {
    await projectWith("core", "feature-flags");
    await putFlag("src/features/projects/flags.ts", "projects.old");
    await putFlag("src/features/billing/flags.ts", "billing.old");
    await putFlag("src/features/billing/deep/flags.ts", "billing.deep");
    await mkdir(join(dir, "src/features/crm"));

    expect(await linesOn("2026-12-31")).toEqual([BILLING_LINE, PROJECTS_LINE]);
  });

  it("prints nothing when the module is not installed", async () => {
    await projectWith("core");
    await putFlag("src/features/projects/flags.ts", "projects.old");

    expect(await linesOn("2026-12-31")).toEqual([]);
  });

  it("prints nothing for a project without features", async () => {
    await projectWith("core", "feature-flags");

    expect(await linesOn("2026-12-31")).toEqual([]);
  });

  it.each([
    ["half past eleven at night", new Date(2026, 11, 30, 23, 30), []],
    [
      "half past midnight the day after",
      new Date(2026, 11, 31, 0, 30),
      [PROJECTS_LINE],
    ],
  ])(
    "takes the day of the computer when no day is given, at %s",
    async (_name, now, expected) => {
      vi.useFakeTimers({ toFake: ["Date"], now });
      await projectWith("core", "feature-flags");
      await putFlag("src/features/projects/flags.ts", "projects.old");

      expect(await linesOn()).toEqual(expected);
    },
  );
});
