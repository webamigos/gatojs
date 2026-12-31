import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ModuleManifest } from "../manifest/schema.js";
import { writeState } from "../manifest/state.js";
import { bundleCli } from "./bundle-cli.js";
import { makeTempDir, removeTempDirs } from "./helpers.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const run = promisify(execFile);

const HOOKS = {
  hooks: {
    PreToolUse: [
      {
        hooks: [
          {
            type: "command",
            command: 'node ".claude/hooks/block-comments.mjs"',
          },
          {
            type: "command",
            command: 'node ".claude/hooks/protect-tests.mjs"',
          },
          {
            type: "command",
            command: 'node ".claude/hooks/protect-gato-files.mjs"',
          },
        ],
      },
    ],
  },
};

const LATE_FLAG_LINE =
  "flags: projects.old in src/features/projects/flags.ts was due for removal on 2020-01-01. Remove the flag and its old code, or give it a later removeBy.";

let bundle: string;
let dir: string;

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

beforeAll(async () => {
  bundle = join(await makeTempDir("gato-bin-flags-bundle-"), "gato.mjs");
  await bundleCli({
    outfile: bundle,
    distribution: "npm",
    version: "0.0.0-test",
  });
  dir = await makeTempDir("gato-bin-flags-");
  await writeState(dir, {
    kitVersion: "0.1.0",
    kitRepo: "https://github.com/webamigos/wa-kit.git",
    kitFormat: 13,
    project: { name: "App", slug: "app" },
    locales: ["en"],
    defaultLocale: "en",
    modules: {
      core: moduleEntry("core"),
      "feature-flags": moduleEntry("feature-flags"),
    },
    projectModules: {},
    ejected: {},
  });
  await mkdir(join(dir, ".claude"));
  await writeFile(join(dir, ".claude/settings.json"), JSON.stringify(HOOKS));
  await writeFile(join(dir, "AGENTS.md"), "# AGENTS.md\n");
  await mkdir(join(dir, "src/features/projects"), { recursive: true });
  await writeFile(
    join(dir, "src/features/projects/flags.ts"),
    'export const flags = [defineFlag({ key: "projects.old", label: { en: "Old" }, default: false, removeBy: "2020-01-01" })];\n',
  );
});

afterAll(async () => {
  await removeTempDirs();
});

describe("the bundled CLI in a project with a late flag", () => {
  it.each([[["doctor"]], [["doctor", "--files"]]])(
    "%j prints the warning once and exits 0",
    async (args) => {
      const { stdout } = await run("node", [bundle, ...args], { cwd: dir });

      expect(
        stdout.split("\n").filter((line) => line.startsWith("flags: ")),
      ).toEqual([LATE_FLAG_LINE]);
    },
  );
});
