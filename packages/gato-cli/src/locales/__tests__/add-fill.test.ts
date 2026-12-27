import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createProjectFromTag,
  makeTaggedKit,
  removeTempDirs,
} from "../../__tests__/helpers.js";
import { add } from "../../commands/add.js";
import type { Runner } from "../../process/runner.js";
import {
  AUDIT_DE_PATH,
  AUDIT_EN,
  AUDIT_EN_PATH,
  AUDIT_PL,
  AUDIT_PL_PATH,
  AUTH_DE,
  AUTH_DE_PATH,
  STATE_PATH,
  CORE_DE,
  CORE_DE_PATH,
  CORE_EN,
  CORE_EN_PATH,
  CORE_PL,
  CORE_PL_PATH,
  NOTES_PL_PATH,
  addEnglishOnlyProjectModule,
  put,
  read,
  readOrNull,
  seedLocaleKit,
  setProjectLocales,
  useGermanLocale,
} from "./add-update-project.js";

// WHY: every test builds git repos through subprocesses; on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const MIGRATE_LINE = "npx prisma migrate dev --name add-audit-logs";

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

async function project(
  prepare: (dir: string) => Promise<void>,
): Promise<{ dir: string; kitDir: string }> {
  const kitDir = await makeTaggedKit(async () => {}, seedLocaleKit);
  const dir = await createProjectFromTag(kitDir, "app", []);
  await prepare(dir);
  return { dir, kitDir };
}

function addAuditLogs(setup: { dir: string; kitDir: string }) {
  return add({
    projectDir: setup.dir,
    modules: ["audit-logs"],
    kitDir: setup.kitDir,
    install: false,
    runner,
    log,
  });
}

describe("gato add fills project-supplied locales from English", () => {
  it("creates the new module's de.json equal to its en.json and reports it as created", async () => {
    const setup = await project(useGermanLocale);

    expect(await addAuditLogs(setup)).toEqual({ added: ["audit-logs"] });

    expect(await read(setup.dir, AUDIT_DE_PATH)).toBe(`{
  "title": "Audit log",
  "filters": {
    "actor": "Actor",
    "action": "Action"
  }
}
`);
    expect(lines()).toContain(
      "created src/features/audit-logs/i18n/de.json: translate the whole file",
    );
    expect(fillLines()).toEqual([
      "created src/features/audit-logs/i18n/de.json: translate the whole file",
    ]);
  });

  it("never writes the shipped en and pl files of core or the new module", async () => {
    const setup = await project(useGermanLocale);

    await addAuditLogs(setup);

    expect(await read(setup.dir, AUDIT_EN_PATH)).toBe(AUDIT_EN);
    expect(await read(setup.dir, AUDIT_PL_PATH)).toBe(AUDIT_PL);
    expect(await read(setup.dir, CORE_EN_PATH)).toBe(CORE_EN);
    expect(await read(setup.dir, CORE_PL_PATH)).toBe(CORE_PL);
  });

  it("keeps complete project translations untouched and does not report them", async () => {
    const setup = await project(useGermanLocale);

    await addAuditLogs(setup);

    expect(await read(setup.dir, CORE_DE_PATH)).toBe(CORE_DE);
    expect(await read(setup.dir, AUTH_DE_PATH)).toBe(AUTH_DE);
    expect(lines().some((line) => line.includes(CORE_DE_PATH))).toBe(false);
    expect(lines().some((line) => line.includes(AUTH_DE_PATH))).toBe(false);
  });

  it("also fills keys missing from existing project files and keeps their translations", async () => {
    const setup = await project(async (dir) => {
      await useGermanLocale(dir);
      await put(
        dir,
        CORE_DE_PATH,
        `{
  "common": {
    "save": "Speichern"
  }
}
`,
      );
    });

    await addAuditLogs(setup);

    expect(await read(setup.dir, CORE_DE_PATH)).toBe(`{
  "common": {
    "save": "Speichern",
    "cancel": "Cancel"
  }
}
`);
    expect(fillLines()).toHaveLength(2);
    expect(fillLines()).toEqual(
      expect.arrayContaining([
        "filled 1 key in src/app/messages/de.json: common.cancel",
        "created src/features/audit-logs/i18n/de.json: translate the whole file",
      ]),
    );
  });

  it("in a pl,en project fills nothing and prints exactly what it printed before", async () => {
    const setup = await project(async (dir) => {
      await setProjectLocales(dir, ["pl", "en"], "pl");
      await addEnglishOnlyProjectModule(dir);
    });

    await addAuditLogs(setup);

    expect(lines()).toEqual([MIGRATE_LINE]);
    expect(await readOrNull(setup.dir, AUDIT_DE_PATH)).toBeNull();
    expect(await readOrNull(setup.dir, NOTES_PL_PATH)).toBeNull();
    expect(await read(setup.dir, AUDIT_PL_PATH)).toBe(AUDIT_PL);
  });

  it("a second add of the same module fails and leaves the translated de.json as it is", async () => {
    const setup = await project(useGermanLocale);
    await addAuditLogs(setup);
    const translated = `{
  "title": "Protokoll",
  "filters": {
    "actor": "Akteur",
    "action": "Aktion"
  }
}
`;
    await put(setup.dir, AUDIT_DE_PATH, translated);
    log.mockClear();

    await expect(addAuditLogs(setup)).rejects.toThrow(
      "Module audit-logs is already installed",
    );

    expect(await read(setup.dir, AUDIT_DE_PATH)).toBe(translated);
    expect(fillLines()).toEqual([]);
  });

  it("a module whose files collide stops before filling anything", async () => {
    const setup = await project(async (dir) => {
      await useGermanLocale(dir);
      await put(dir, AUDIT_EN_PATH, "{}\n");
    });

    await expect(addAuditLogs(setup)).rejects.toThrow(
      "Files already exist; stopped without changes:\n  src/features/audit-logs/i18n/en.json",
    );

    expect(await readOrNull(setup.dir, AUDIT_DE_PATH)).toBeNull();
    expect(fillLines()).toEqual([]);
  });

  it.each([
    ["src/app/messages/de.json", CORE_DE_PATH],
    ["src/features/auth/i18n/de.json", AUTH_DE_PATH],
  ])(
    "a malformed %s fails the add before module files or the state are written",
    async (message, path) => {
      const setup = await project(async (dir) => {
        await useGermanLocale(dir);
        await put(dir, path, "{ broken\n");
      });
      const stateBefore = await read(setup.dir, STATE_PATH);

      await expect(addAuditLogs(setup)).rejects.toThrow(
        `${message} is not valid JSON`,
      );

      expect(await read(setup.dir, STATE_PATH)).toBe(stateBefore);
      expect(existsSync(join(setup.dir, "src/features/audit-logs"))).toBe(
        false,
      );
      expect(await read(setup.dir, path)).toBe("{ broken\n");
    },
  );
});
