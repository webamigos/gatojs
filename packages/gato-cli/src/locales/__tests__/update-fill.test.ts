import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createProjectFromTag,
  makeTaggedKit,
  makeTempDir,
  removeTempDirs,
} from "../../__tests__/helpers.js";
import { update } from "../../commands/update.js";
import { spawnRunner } from "../../process/runner.js";
import type { Runner } from "../../process/runner.js";
import { cloneSourceVersion } from "../../source/fetch.js";
import {
  AUTH_DE,
  AUTH_EN,
  AUTH_DE_PATH,
  AUTH_EN_PATH,
  AUTH_EN_WITH_NEW_KEY,
  AUTH_PL,
  AUTH_PL_PATH,
  CORE_DE,
  CORE_DE_PATH,
  CORE_EN,
  CORE_EN_PATH,
  CORE_PL,
  CORE_PL_PATH,
  DEMO_DE_PATH,
  DEMO_EN,
  DEMO_EN_PATH,
  STATE_PATH,
  NOTES_PL_PATH,
  addEnglishOnlyProjectModule,
  commitAll,
  put,
  read,
  readOrNull,
  seedLocaleKit,
  setProjectLocales,
  useGermanLocale,
} from "./add-update-project.js";

// WHY: every test builds git repos through several subprocesses; on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const HEADER = "Updating GatoJS 0.1.0 → 0.2.0";
const RESOLVE_LINE =
  "Resolve the conflicts, then run: npm run gato -- generate && npm install";
const UNDO_LINE = "To undo the whole update: git restore . && git clean -fd";
const NOTES_LINE =
  "Release notes: https://github.com/webamigos/wa-kit/releases";
const AUTH_MODULE = "src/features/auth/module.ts";
const FILLED_HEADING = "Texts to translate:";
const AUTH_DE_FILLED = `{
  "sign-in-title": "Anmelden",
  "sign-in-description": "Melden Sie sich an",
  "new-key": "New key"
}
`;

let log: ReturnType<typeof vi.fn<(line: string) => void>>;
const runner = vi.fn<Runner>(async () => {});

beforeEach(() => {
  log = vi.fn<(line: string) => void>();
});

afterEach(async () => {
  await removeTempDirs();
});

function lines(): string[] {
  return log.mock.calls.map(([line]) => line);
}

function fillLines(): string[] {
  return lines()
    .map((line) => line.trim())
    .filter((line) => /^(filled|created|would fill|would create)\b/.test(line));
}

type Setup = { dir: string; baseKitDir: string; targetKitDir: string };

async function cloneTag(kitDir: string, version: string): Promise<string> {
  return cloneSourceVersion({
    source: kitDir,
    version,
    runner: spawnRunner,
    tmpDir: await makeTempDir("gato-fill-tag-"),
    name: "kit",
  });
}

const addNewAuthKey = async (kitDir: string) => {
  await put(kitDir, AUTH_EN_PATH, AUTH_EN_WITH_NEW_KEY);
};

const changeAuthModule = async (kitDir: string) => {
  await put(
    kitDir,
    AUTH_MODULE,
    'export default { key: "auth", version: "v0.2.0" };\n',
  );
};

const exec = promisify(execFile);

async function seedWithoutCoreMessages(kitDir: string): Promise<void> {
  await seedLocaleKit(kitDir);
  await rm(join(kitDir, CORE_EN_PATH));
  await rm(join(kitDir, CORE_PL_PATH));
}

async function prepare(input: {
  kit: (kitDir: string) => Promise<void>;
  project: (dir: string) => Promise<void>;
  seed?: (kitDir: string) => Promise<void>;
  modules?: string[];
}): Promise<Setup> {
  const kitDir = await makeTaggedKit(input.kit, input.seed ?? seedLocaleKit);
  const dir = await createProjectFromTag(kitDir, "app", input.modules ?? []);
  await input.project(dir);
  await commitAll(dir);
  return {
    dir,
    baseKitDir: await cloneTag(kitDir, "0.1.0"),
    targetKitDir: await cloneTag(kitDir, "0.2.0"),
  };
}

function run(setup: Setup, dryRun = false) {
  return update({
    projectDir: setup.dir,
    version: "0.2.0",
    baseKitDir: setup.baseKitDir,
    targetKitDir: setup.targetKitDir,
    dryRun,
    install: false,
    runner,
    log,
  });
}

describe("gato update fills project-supplied locales from English", () => {
  it("adds a key added upstream to the project's de.json and keeps its translations", async () => {
    const setup = await prepare({
      kit: addNewAuthKey,
      project: useGermanLocale,
    });

    expect(await run(setup)).toEqual({ exitCode: 0 });

    expect(await read(setup.dir, AUTH_DE_PATH)).toBe(AUTH_DE_FILLED);
    expect(await read(setup.dir, AUTH_EN_PATH)).toBe(AUTH_EN_WITH_NEW_KEY);
    expect(await read(setup.dir, CORE_DE_PATH)).toBe(CORE_DE);
  });

  it("lists the filled file under a Texts to translate section of the report", async () => {
    const setup = await prepare({
      kit: addNewAuthKey,
      project: useGermanLocale,
    });

    await run(setup);

    const report = lines().map((line) => line.trim());
    expect(report).toContain(FILLED_HEADING);
    expect(report).toContain(
      "filled 1 key in src/features/auth/i18n/de.json: new-key",
    );
    expect(report.indexOf(FILLED_HEADING)).toBeLessThan(
      report.indexOf("filled 1 key in src/features/auth/i18n/de.json: new-key"),
    );
    expect(report.indexOf(HEADER)).toBeLessThan(report.indexOf(FILLED_HEADING));
    expect(fillLines()).toEqual([
      "filled 1 key in src/features/auth/i18n/de.json: new-key",
    ]);
  });

  it("never writes the shipped pl file while filling", async () => {
    const setup = await prepare({
      kit: addNewAuthKey,
      project: useGermanLocale,
    });

    await run(setup);

    expect(await read(setup.dir, AUTH_PL_PATH)).toBe(AUTH_PL);
  });

  it("with --dry-run writes nothing and reports what it would fill", async () => {
    const setup = await prepare({
      kit: addNewAuthKey,
      project: useGermanLocale,
    });

    expect(await run(setup, true)).toEqual({ exitCode: 0 });

    expect(await read(setup.dir, AUTH_DE_PATH)).toBe(AUTH_DE);
    expect(fillLines()).toEqual([
      "would fill 1 key in src/features/auth/i18n/de.json: new-key",
    ]);
  });

  it("with a conflict fills nothing and prints the conflict report unchanged", async () => {
    const setup = await prepare({
      kit: async (kitDir) => {
        await addNewAuthKey(kitDir);
        await changeAuthModule(kitDir);
      },
      project: async (dir) => {
        await useGermanLocale(dir);
        await put(
          dir,
          AUTH_MODULE,
          'export default { key: "auth", local: true };\n',
        );
      },
    });

    expect(await run(setup)).toEqual({ exitCode: 1 });

    expect(await read(setup.dir, AUTH_DE_PATH)).toBe(AUTH_DE);
    expect(lines()).toEqual([
      HEADER,
      "  updated        src/features/auth/i18n/en.json",
      "  conflict       src/features/auth/module.ts",
      NOTES_LINE,
      RESOLVE_LINE,
      UNDO_LINE,
    ]);
  });

  it("with nothing to fill prints no Texts to translate section", async () => {
    const setup = await prepare({
      kit: changeAuthModule,
      project: useGermanLocale,
    });

    expect(await run(setup)).toEqual({ exitCode: 0 });

    expect(lines()).toEqual([
      HEADER,
      "  updated        src/features/auth/module.ts",
      NOTES_LINE,
    ]);
    expect(await read(setup.dir, AUTH_DE_PATH)).toBe(AUTH_DE);
  });

  it("in a pl,en project fills nothing and prints only the plan and the release notes", async () => {
    const setup = await prepare({
      kit: addNewAuthKey,
      project: async (dir) => {
        await setProjectLocales(dir, ["pl", "en"], "pl");
        await addEnglishOnlyProjectModule(dir);
      },
    });

    expect(await run(setup)).toEqual({ exitCode: 0 });

    expect(lines()).toEqual([
      HEADER,
      "  updated        src/features/auth/i18n/en.json",
      NOTES_LINE,
    ]);
    expect(await readOrNull(setup.dir, NOTES_PL_PATH)).toBeNull();
    expect(await read(setup.dir, AUTH_PL_PATH)).toBe(AUTH_PL);
  });

  it("in a pl,en project --dry-run prints only the plan and the release notes", async () => {
    const setup = await prepare({
      kit: addNewAuthKey,
      project: async (dir) => {
        await setProjectLocales(dir, ["pl", "en"], "pl");
        await addEnglishOnlyProjectModule(dir);
      },
    });

    await run(setup, true);

    expect(lines()).toEqual([
      "Update plan for GatoJS 0.1.0 → 0.2.0 (project not changed)",
      "  updated        src/features/auth/i18n/en.json",
      NOTES_LINE,
    ]);
  });

  it("a second update to the same version fills nothing", async () => {
    const setup = await prepare({
      kit: addNewAuthKey,
      project: useGermanLocale,
    });
    await run(setup);
    await commitAll(setup.dir);
    log.mockClear();

    expect(await run(setup)).toEqual({ exitCode: 0 });

    expect(lines()).toEqual(["Project is already on GatoJS 0.2.0"]);
    expect(await read(setup.dir, AUTH_DE_PATH)).toBe(AUTH_DE_FILLED);
  });

  it("with --dry-run and a conflict prints the dry-run plan without any fill lines", async () => {
    const setup = await prepare({
      kit: async (kitDir) => {
        await addNewAuthKey(kitDir);
        await changeAuthModule(kitDir);
      },
      project: async (dir) => {
        await useGermanLocale(dir);
        await put(
          dir,
          AUTH_MODULE,
          'export default { key: "auth", local: true };\n',
        );
      },
    });

    expect(await run(setup, true)).toEqual({ exitCode: 0 });

    expect(lines()).toEqual([
      "Update plan for GatoJS 0.1.0 → 0.2.0 (project not changed)",
      "  updated        src/features/auth/i18n/en.json",
      "  conflict       src/features/auth/module.ts",
      NOTES_LINE,
    ]);
    expect(await read(setup.dir, AUTH_DE_PATH)).toBe(AUTH_DE);
  });

  it("with --dry-run reports the de.json it would create for module messages new upstream", async () => {
    const setup = await prepare({
      kit: async (kitDir) => {
        await put(kitDir, DEMO_EN_PATH, DEMO_EN);
      },
      project: useGermanLocale,
      modules: ["demo"],
    });

    expect(await run(setup, true)).toEqual({ exitCode: 0 });

    expect(fillLines()).toEqual([
      "would create src/features/demo/i18n/de.json",
    ]);
    expect(existsSync(join(setup.dir, DEMO_DE_PATH))).toBe(false);
  });

  it("creates the de.json for module messages new upstream as a copy of en.json", async () => {
    const setup = await prepare({
      kit: async (kitDir) => {
        await put(kitDir, DEMO_EN_PATH, DEMO_EN);
      },
      project: useGermanLocale,
      modules: ["demo"],
    });

    expect(await run(setup)).toEqual({ exitCode: 0 });

    expect(await read(setup.dir, DEMO_DE_PATH)).toBe(DEMO_EN);
    expect(fillLines()).toEqual([
      "created src/features/demo/i18n/de.json: translate the whole file",
    ]);
  });

  it("with --dry-run reports the core de.json it would create when core messages are new upstream", async () => {
    const setup = await prepare({
      seed: seedWithoutCoreMessages,
      kit: async (kitDir) => {
        await put(kitDir, CORE_EN_PATH, CORE_EN);
        await put(kitDir, CORE_PL_PATH, CORE_PL);
      },
      project: async (dir) => {
        await setProjectLocales(dir, ["de", "en"], "de");
        await put(dir, AUTH_DE_PATH, AUTH_DE);
      },
    });

    expect(await run(setup, true)).toEqual({ exitCode: 0 });

    expect(fillLines()).toEqual(["would create src/app/messages/de.json"]);
    expect(existsSync(join(setup.dir, CORE_DE_PATH))).toBe(false);
  });

  it("a malformed core de.json fails the update before any file or the state is written", async () => {
    const setup = await prepare({
      kit: addNewAuthKey,
      project: async (dir) => {
        await useGermanLocale(dir);
        await put(dir, CORE_DE_PATH, '{ "common": \n');
      },
    });
    const stateBefore = await read(setup.dir, STATE_PATH);

    await expect(run(setup)).rejects.toThrow(
      "src/app/messages/de.json is not valid JSON",
    );

    expect(await read(setup.dir, STATE_PATH)).toBe(stateBefore);
    expect(await read(setup.dir, AUTH_EN_PATH)).toBe(AUTH_EN);
    expect(await read(setup.dir, CORE_DE_PATH)).toBe('{ "common": \n');
    const { stdout } = await exec("git", ["status", "--porcelain"], {
      cwd: setup.dir,
    });
    expect(stdout).toBe("");
  });

  it("a malformed module de.json fails the update before any file or the state is written", async () => {
    const setup = await prepare({
      kit: addNewAuthKey,
      project: async (dir) => {
        await useGermanLocale(dir);
        await put(dir, AUTH_DE_PATH, "not json\n");
      },
    });
    const stateBefore = await read(setup.dir, STATE_PATH);

    await expect(run(setup)).rejects.toThrow(
      "src/features/auth/i18n/de.json is not valid JSON",
    );

    expect(await read(setup.dir, STATE_PATH)).toBe(stateBefore);
    expect(await read(setup.dir, AUTH_EN_PATH)).toBe(AUTH_EN);
    const { stdout } = await exec("git", ["status", "--porcelain"], {
      cwd: setup.dir,
    });
    expect(stdout).toBe("");
  });
});
