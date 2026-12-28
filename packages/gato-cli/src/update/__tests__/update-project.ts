import {
  createProjectFromTag,
  makeTaggedKit,
  makeTempDir,
} from "../../__tests__/helpers.js";
import { update } from "../../commands/update.js";
import {
  commitAll,
  put,
  read,
  seedLocaleKit,
} from "../../locales/__tests__/add-update-project.js";
import { spawnRunner } from "../../process/runner.js";
import type { Runner } from "../../process/runner.js";
import { cloneSourceVersion } from "../../source/fetch.js";

export const NOTES_LINE =
  "Release notes: https://github.com/webamigos/wa-kit/releases";
export const TRANSLATE_LINE =
  'Translate the texts listed under "Texts to translate"; leave an "old English" text that is already right in that language';
export const ALL_TESTS_LINE =
  "Run npm run test:all once: it also runs the tests of GatoJS and can take 20 minutes";
export const RESOLVE_LINE =
  "Resolve the conflicts, then run: npm run gato -- generate && npm install";
export const UNDO_LINE =
  "To undo the whole update: git restore . && git clean -fd";
export const AUTH_MODULE = "src/features/auth/module.ts";
export const AUTH_SCHEMA = "prisma/schema/auth.prisma";

export const CORE_ENTRY = `[
  {
    "release": "0.2.0",
    "module": "core",
    "change": "A changed.",
    "action": "Do B."
  }
]
`;
export const CORE_ENTRY_LINES = [
  "Breaking changes since 0.1.0:",
  "  0.2.0 core: A changed.",
  "    To do: Do B.",
];

export type Setup = { dir: string; baseKitDir: string; targetKitDir: string };

type Change = (dir: string) => Promise<void>;

export const putEntries =
  (entries: string): Change =>
  (kitDir) =>
    put(kitDir, "gato/breaking-changes.json", entries);

export const changeAuthModule: Change = (kitDir) =>
  put(kitDir, AUTH_MODULE, 'export default { key: "auth", next: true };\n');

export const changeSchema: Change = (kitDir) =>
  put(
    kitDir,
    AUTH_SCHEMA,
    "model User {\n  id String @id\n  email String\n  // gato:relations:start\n  // gato:relations:end\n}\n",
  );

export const addTestAll: Change = async (dir) => {
  const json = JSON.parse(await read(dir, "package.json")) as {
    scripts: Record<string, string>;
  };
  json.scripts["test:all"] = "vitest run";
  await put(dir, "package.json", `${JSON.stringify(json, null, 2)}\n`);
};

export const breakRegion: Change = async (dir) => {
  const env = await read(dir, ".env.example");
  await put(dir, ".env.example", env.replace("# gato:modules:end\n", ""));
};

export async function prepareUpdate(input: {
  base?: Change[];
  target: Change[];
  project?: Change[];
  modules?: string[];
}): Promise<Setup> {
  const applyAll = (changes: Change[]) => async (dir: string) => {
    for (const change of changes) {
      await change(dir);
    }
  };
  const kitDir = await makeTaggedKit(
    applyAll(input.target),
    applyAll([seedLocaleKit, ...(input.base ?? [])]),
  );
  const dir = await createProjectFromTag(kitDir, "app", input.modules ?? []);
  if (input.project) {
    await applyAll(input.project)(dir);
    await commitAll(dir);
  }
  const clone = async (version: string) =>
    cloneSourceVersion({
      source: kitDir,
      version,
      runner: spawnRunner,
      tmpDir: await makeTempDir("gato-update-tag-"),
      name: "kit",
    });
  return {
    dir,
    baseKitDir: await clone("0.1.0"),
    targetKitDir: await clone("0.2.0"),
  };
}

export type Outcome = {
  lines: string[];
  exitCode: 0 | 1 | null;
  error: Error | null;
  commands: string[];
};

export async function runUpdate(
  setup: Setup,
  options: {
    dryRun?: boolean;
    install?: boolean;
    cliVersion?: string;
    version?: string;
    npm?: (log: (line: string) => void) => Promise<void>;
  } = {},
): Promise<Outcome> {
  const lines: string[] = [];
  const commands: string[] = [];
  const log = (line: string) => {
    lines.push(line);
  };
  const runner: Runner = async (command, args) => {
    commands.push([command, ...args].join(" "));
    await options.npm?.(log);
  };
  try {
    const { exitCode } = await update({
      projectDir: setup.dir,
      version: options.version ?? "0.2.0",
      baseKitDir: setup.baseKitDir,
      targetKitDir: setup.targetKitDir,
      dryRun: options.dryRun ?? false,
      install: options.install ?? true,
      cliVersion: options.cliVersion,
      runner,
      log,
    });
    return { lines, exitCode, error: null, commands };
  } catch (error) {
    return { lines, exitCode: null, error: error as Error, commands };
  }
}
