import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  installedModules,
  projectModuleManifests,
  readState,
  registeredModules,
  writeState,
} from "../state.js";
import { moduleManifestSchema } from "../schema.js";
import type { GatoState } from "../schema.js";

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "wa-kit-state-"));
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

function stateWith(names: string[], projectNames: string[] = []): GatoState {
  return {
    kitVersion: "0.0.0",
    kitRepo: "https://github.com/webamigos/wa-kit.git",
    kitFormat: 13,
    project: { name: "Gato Project", slug: "gato-project" },
    locales: ["pl", "en"],
    defaultLocale: "pl",
    modules: Object.fromEntries(
      names.map((name) => [
        name,
        {
          version: "1.0.0",
          manifest: moduleManifestSchema.parse({
            name,
            version: "1.0.0",
            description: name,
          }),
          files: { [`src/features/${name}/module.ts`]: "a".repeat(64) },
        },
      ]),
    ),
    projectModules: Object.fromEntries(
      projectNames.map((name) => [
        name,
        {
          manifest: moduleManifestSchema.parse({
            name,
            version: "0.1.0",
            description: name,
            files: [`src/features/${name}/**`],
          }),
        },
      ]),
    ),
    ejected: {},
  };
}

const NOTES_MANIFEST = {
  name: "notes",
  version: "0.1.0",
  description: "Notatki",
  requires: [],
  files: ["src/features/notes/**", "prisma/schema/notes.prisma"],
  dependencies: {},
  devDependencies: {},
  env: [{ name: "NOTES_LIMIT", example: "10" }],
  schemaRelations: [{ model: "Organization", field: "notes Note[]" }],
  compose: null,
  selfhostCompose: null,
  ciSteps: null,
  workspaces: [],
  scripts: {},
  verify: null,
};

const DEMO_ENTRY = {
  version: "1.0.0",
  manifest: {
    name: "demo",
    version: "1.0.0",
    description: "demo",
    files: ["src/features/demo/**"],
  },
  files: {},
};

async function writeRawState(raw: Record<string, unknown>): Promise<void> {
  await mkdir(join(tmp, ".gato"), { recursive: true });
  await writeFile(
    join(tmp, ".gato/state.json"),
    JSON.stringify({
      gatoVersion: "0.0.0",
      gatoFormat: 13,
      ...Object.fromEntries(
        Object.entries(raw).map(([key, value]) => [
          key === "kitFormat" ? "gatoFormat" : key,
          value,
        ]),
      ),
    }),
  );
}

describe("kit state", () => {
  it("readState zgłasza brak pliku z nazwą katalogu", async () => {
    await expect(readState(tmp)).rejects.toThrow(
      `No .gato/state.json in ${tmp}`,
    );
  });

  it("writeState + readState round-trip, moduły posortowane", async () => {
    await writeState(tmp, stateWith(["uploads", "core", "api-keys"]));
    const raw = await readFile(join(tmp, ".gato/state.json"), "utf8");
    expect(Object.keys(JSON.parse(raw).modules)).toEqual([
      "api-keys",
      "core",
      "uploads",
    ]);
    expect(raw.endsWith("\n")).toBe(true);
    expect(raw).toContain('\n  "gatoVersion"');
    expect(installedModules(await readState(tmp)).map((m) => m.name)).toEqual([
      "core",
      "api-keys",
      "uploads",
    ]);
  });

  it("readState odrzuca niepoprawny plik", async () => {
    await writeState(tmp, stateWith(["core"]));
    const { writeFile } = await import("node:fs/promises");
    await writeFile(
      join(tmp, ".gato/state.json"),
      JSON.stringify({ gatoVersion: 1 }),
    );
    await expect(readState(tmp)).rejects.toThrow();
  });

  it("stary kit.json bez nowych pol dostaje wartosci domyslne", async () => {
    await mkdir(join(tmp, ".gato"), { recursive: true });
    await writeFile(
      join(tmp, ".gato/state.json"),
      JSON.stringify({ gatoVersion: "0.0.0", gatoFormat: 13, modules: {} }),
    );
    expect(await readState(tmp)).toEqual({
      kitVersion: "0.0.0",
      kitRepo: "https://github.com/webamigos/wa-kit.git",
      kitFormat: 13,
      project: { name: "WA App", slug: "wa-app" },
      locales: ["pl", "en"],
      defaultLocale: "pl",
      modules: {},
      projectModules: {},
      ejected: {},
    });
  });

  it("writeState zapisuje klucze w kolejnosci gatoVersion, gatoRepo, gatoFormat, project, locales, defaultLocale, modules, projectModules, ejected", async () => {
    await writeState(tmp, {
      kitVersion: "1.2.3",
      kitRepo: "https://example.com/kit.git",
      kitFormat: 13,
      project: { name: "Moj", slug: "moj" },
      locales: ["pl"],
      defaultLocale: "pl",
      modules: {},
      projectModules: {},
      ejected: {},
    });
    expect(await readFile(join(tmp, ".gato/state.json"), "utf8")).toBe(
      '{\n  "gatoVersion": "1.2.3",\n  "gatoRepo": "https://example.com/kit.git",\n  "gatoFormat": 13,\n  "project": {\n    "name": "Moj",\n    "slug": "moj"\n  },\n  "locales": [\n    "pl"\n  ],\n  "defaultLocale": "pl",\n  "modules": {},\n  "projectModules": {},\n  "ejected": {}\n}\n',
    );
  });

  it("writeState zapisuje te same klucze niezaleznie od kolejnosci w wejsciu", async () => {
    await writeState(tmp, {
      ejected: {},
      projectModules: {},
      modules: {},
      locales: ["pl"],
      defaultLocale: "pl",
      project: { name: "Moj", slug: "moj" },
      kitFormat: 13,
      kitRepo: "https://example.com/kit.git",
      kitVersion: "1.2.3",
    });
    expect(await readFile(join(tmp, ".gato/state.json"), "utf8")).toBe(
      '{\n  "gatoVersion": "1.2.3",\n  "gatoRepo": "https://example.com/kit.git",\n  "gatoFormat": 13,\n  "project": {\n    "name": "Moj",\n    "slug": "moj"\n  },\n  "locales": [\n    "pl"\n  ],\n  "defaultLocale": "pl",\n  "modules": {},\n  "projectModules": {},\n  "ejected": {}\n}\n',
    );
  });

  it("installedModules stawia core pierwszy, gdy w wejsciu jest po module alfabetycznie wczesniejszym", () => {
    expect(
      installedModules(stateWith(["core", "api-keys"])).map((m) => m.name),
    ).toEqual(["core", "api-keys"]);
    expect(
      installedModules(stateWith(["api-keys", "core"])).map((m) => m.name),
    ).toEqual(["core", "api-keys"]);
  });

  it("readState nie maskuje bledu innego niz brak pliku", async () => {
    await mkdir(join(tmp, ".gato/state.json"), { recursive: true });
    const error = await readState(tmp).then(
      () => null,
      (e: Error) => e,
    );
    expect(error?.message).toContain("EISDIR");
    expect(error?.message).not.toContain("No .gato/state.json");
  });
  it("writeState sortuje moduly projektu: zeta, alfa -> alfa, zeta", async () => {
    await writeState(tmp, stateWith([], ["zeta", "alfa"]));
    const raw = await readFile(join(tmp, ".gato/state.json"), "utf8");
    expect(Object.keys(JSON.parse(raw).projectModules)).toEqual([
      "alfa",
      "zeta",
    ]);
    expect(raw.indexOf('"alfa"')).toBeLessThan(raw.indexOf('"zeta"'));
  });

  it("writeState + readState zachowuje modul projektu notes bez zmian", async () => {
    const state = stateWith([]);
    state.projectModules = { notes: { manifest: NOTES_MANIFEST } };
    await writeState(tmp, state);
    expect((await readState(tmp)).projectModules).toEqual({
      notes: { manifest: NOTES_MANIFEST },
    });
  });

  it("kit.json bez projectModules daje projectModules rowne pustemu obiektowi", async () => {
    await writeRawState({ modules: {} });
    expect((await readState(tmp)).projectModules).toEqual({});
  });

  it("readState odrzuca klucz projectModules inny niz manifest.name", async () => {
    await writeRawState({
      modules: {},
      projectModules: {
        notes: {
          manifest: {
            ...NOTES_MANIFEST,
            name: "inne",
            files: ["src/features/notes/**", "src/features/inne/**"],
          },
        },
      },
    });
    await expect(readState(tmp)).rejects.toThrow(
      'projectModules.notes: name "inne" does not match the key',
    );
  });

  it("readState odrzuca nazwe jednoczesnie w modules i projectModules", async () => {
    await writeRawState({
      modules: { demo: DEMO_ENTRY },
      projectModules: {
        demo: { manifest: { ...DEMO_ENTRY.manifest } },
      },
    });
    await expect(readState(tmp)).rejects.toThrow(
      "Module demo is both a GatoJS module and a project module",
    );
  });

  it("readState odrzuca requires modulu projektu spoza modules i projectModules", async () => {
    await writeRawState({
      modules: {},
      projectModules: {
        notes: { manifest: { ...NOTES_MANIFEST, requires: ["uploads"] } },
      },
    });
    await expect(readState(tmp)).rejects.toThrow(
      "Project module notes requires a module that is not installed: uploads",
    );
  });

  it("readState odrzuca files modulu projektu bez wzorca src/features/<name>/", async () => {
    await writeRawState({
      modules: {},
      projectModules: {
        notes: { manifest: { ...NOTES_MANIFEST, files: ["lib/notes/**"] } },
      },
    });
    await expect(readState(tmp)).rejects.toThrow(
      "Project module notes: files must cover src/features/notes/**",
    );
  });

  it("readState odrzuca files z katalogiem o nazwie zaczynajacej sie od nazwy modulu", async () => {
    await writeRawState({
      modules: {},
      projectModules: {
        notes: {
          manifest: {
            ...NOTES_MANIFEST,
            files: ["src/features/notes-extra/**"],
          },
        },
      },
    });
    await expect(readState(tmp)).rejects.toThrow(
      "Project module notes: files must cover src/features/notes/**",
    );
  });

  it("readState odrzuca files modulu projektu ze wzorcem cudzego feature", async () => {
    await writeRawState({
      modules: {},
      projectModules: {
        notes: {
          manifest: { ...NOTES_MANIFEST, files: ["src/features/other/**"] },
        },
      },
    });
    await expect(readState(tmp)).rejects.toThrow(
      "Project module notes: files must cover src/features/notes/**",
    );
  });

  it("readState przyjmuje modul projektu wymagajacy modulu kitu", async () => {
    await writeRawState({
      modules: { demo: DEMO_ENTRY },
      projectModules: {
        notes: { manifest: { ...NOTES_MANIFEST, requires: ["demo"] } },
      },
    });
    expect(
      (await readState(tmp)).projectModules["notes"]?.manifest.requires,
    ).toEqual(["demo"]);
  });

  it("readState przyjmuje modul projektu wymagajacy innego modulu projektu", async () => {
    await writeRawState({
      modules: {},
      projectModules: {
        notes: { manifest: { ...NOTES_MANIFEST, requires: ["tags"] } },
        tags: {
          manifest: {
            ...NOTES_MANIFEST,
            name: "tags",
            files: ["src/features/tags/**"],
          },
        },
      },
    });
    expect(
      (await readState(tmp)).projectModules["notes"]?.manifest.requires,
    ).toEqual(["tags"]);
  });

  it("projectModuleManifests zwraca manifesty alfabetycznie", () => {
    expect(
      projectModuleManifests(stateWith([], ["zeta", "alfa"])).map(
        (m) => m.name,
      ),
    ).toEqual(["alfa", "zeta"]);
  });

  it("projectModuleManifests bez modulow projektu zwraca pusta liste", () => {
    expect(projectModuleManifests(stateWith(["core"]))).toEqual([]);
  });

  it("registeredModules: core, moduly kitu alfabetycznie, potem moduly projektu alfabetycznie", () => {
    expect(
      registeredModules(
        stateWith(["uploads", "core", "api-keys"], ["zeta", "alfa"]),
      ).map((m) => m.name),
    ).toEqual(["core", "api-keys", "uploads", "alfa", "zeta"]);
  });
});

const UNSUPPORTED_FORMAT_99 =
  "This project uses GatoJS format 99; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>";

const LOGIN_EJECTED = { reason: "custom login", ejectedAt: "2026-11-23" };
const BUTTON_EJECTED = { reason: "brand button", ejectedAt: "2026-11-24" };

describe("kit state: the reserved project module key app", () => {
  it("readState rejects a project module keyed app", async () => {
    await writeRawState({
      modules: {},
      projectModules: {
        app: {
          manifest: {
            ...NOTES_MANIFEST,
            name: "app",
            files: ["src/features/app/**"],
          },
        },
      },
    });
    await expect(readState(tmp)).rejects.toThrow(
      'projectModules.app: "app" is reserved for core-hosted slot config (modules.app)',
    );
  });

  it("readState accepts a project module keyed apps", async () => {
    await writeRawState({
      modules: {},
      projectModules: {
        apps: {
          manifest: {
            ...NOTES_MANIFEST,
            name: "apps",
            files: ["src/features/apps/**"],
          },
        },
      },
    });
    expect(Object.keys((await readState(tmp)).projectModules)).toEqual([
      "apps",
    ]);
  });

  it("readState accepts a project module keyed app-store", async () => {
    await writeRawState({
      modules: {},
      projectModules: {
        "app-store": {
          manifest: {
            ...NOTES_MANIFEST,
            name: "app-store",
            files: ["src/features/app-store/**"],
          },
        },
      },
    });
    expect(Object.keys((await readState(tmp)).projectModules)).toEqual([
      "app-store",
    ]);
  });
});

describe("kit state: kitFormat and ejected", () => {
  it("readState of a file without ejected gives no ejected files", async () => {
    await writeRawState({ modules: {} });
    const state = await readState(tmp);
    expect(state.kitFormat).toBe(13);
    expect(state.ejected).toEqual({});
  });

  it("readState keeps kitFormat 13 and an ejected entry", async () => {
    await writeRawState({
      kitFormat: 13,
      modules: {},
      ejected: { "src/a.ts": LOGIN_EJECTED },
    });
    const state = await readState(tmp);
    expect(state.kitFormat).toBe(13);
    expect(state.ejected).toEqual({
      "src/a.ts": { reason: "custom login", ejectedAt: "2026-11-23" },
    });
  });

  it("readState of kitFormat 99 rejects with the update gato-cli message", async () => {
    await writeRawState({ kitFormat: 99, modules: {} });
    await expect(readState(tmp)).rejects.toMatchObject({
      message: UNSUPPORTED_FORMAT_99,
    });
  });

  it("readState keeps kitFormat 13", async () => {
    await writeRawState({ kitFormat: 13, modules: {} });
    const state = await readState(tmp);
    expect(state.kitFormat).toBe(13);
  });

  it("readState keeps kitFormat 16", async () => {
    await writeRawState({ kitFormat: 16, modules: {} });
    expect((await readState(tmp)).kitFormat).toBe(16);
  });

  it("readState keeps kitFormat 17", async () => {
    await writeRawState({ kitFormat: 17, modules: {} });
    expect((await readState(tmp)).kitFormat).toBe(17);
  });

  it("readState keeps kitFormat 18", async () => {
    await writeRawState({ kitFormat: 18, modules: {} });
    expect((await readState(tmp)).kitFormat).toBe(18);
  });

  it("readState keeps kitFormat 19", async () => {
    await writeRawState({ kitFormat: 19, modules: {} });
    expect((await readState(tmp)).kitFormat).toBe(19);
  });

  it("readState of kitFormat 28 rejects with the update gato-cli message", async () => {
    await writeRawState({ kitFormat: 28, modules: {} });
    await expect(readState(tmp)).rejects.toHaveProperty(
      "message",
      "This project uses GatoJS format 28; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
    );
  });

  it("readState rejects an ejected entry with a blank reason", async () => {
    await writeRawState({
      modules: {},
      ejected: { "src/a.ts": { reason: "  ", ejectedAt: "2026-11-23" } },
    });
    await expect(readState(tmp)).rejects.toThrow();
  });

  it("writeState writes the keys in the order gatoVersion, gatoRepo, gatoFormat, project, locales, defaultLocale, modules, projectModules, ejected", async () => {
    await writeState(tmp, {
      ...stateWith(["core"], ["notes"]),
      kitFormat: 13,
      ejected: { "src/a.ts": LOGIN_EJECTED },
    });
    const raw = await readFile(join(tmp, ".gato/state.json"), "utf8");
    expect(Object.keys(JSON.parse(raw))).toEqual([
      "gatoVersion",
      "gatoRepo",
      "gatoFormat",
      "project",
      "locales",
      "defaultLocale",
      "modules",
      "projectModules",
      "ejected",
    ]);
    expect(raw).toContain(
      '\n  "gatoRepo": "https://github.com/webamigos/wa-kit.git",\n  "gatoFormat": 13,\n  "project": {',
    );
  });

  it("writeState writes ejected sorted by path: src/b.ts, src/a.ts -> src/a.ts, src/b.ts", async () => {
    await writeState(tmp, {
      ...stateWith([]),
      ejected: { "src/b.ts": BUTTON_EJECTED, "src/a.ts": LOGIN_EJECTED },
    });
    const raw = await readFile(join(tmp, ".gato/state.json"), "utf8");
    expect(Object.keys(JSON.parse(raw).ejected)).toEqual([
      "src/a.ts",
      "src/b.ts",
    ]);
    expect(raw.indexOf('"src/a.ts"')).toBeGreaterThan(-1);
    expect(raw.indexOf('"src/a.ts"')).toBeLessThan(raw.indexOf('"src/b.ts"'));
  });

  it("writeState sorts ejected by code point, so an uppercase path comes before a lowercase one", async () => {
    await writeState(tmp, {
      ...stateWith([]),
      ejected: { "src/a.ts": LOGIN_EJECTED, "src/Z.ts": BUTTON_EJECTED },
    });
    const raw = await readFile(join(tmp, ".gato/state.json"), "utf8");
    expect(Object.keys(JSON.parse(raw).ejected)).toEqual([
      "src/Z.ts",
      "src/a.ts",
    ]);
  });

  it("writeState writes the ejected entry as the last block of the file", async () => {
    await writeState(tmp, {
      ...stateWith([]),
      ejected: { "src/a.ts": LOGIN_EJECTED },
    });
    expect(
      (await readFile(join(tmp, ".gato/state.json"), "utf8")).endsWith(
        '  "projectModules": {},\n  "ejected": {\n    "src/a.ts": {\n      "reason": "custom login",\n      "ejectedAt": "2026-11-23"\n    }\n  }\n}\n',
      ),
    ).toBe(true);
  });

  it("an ejected entry survives readState and writeState byte for byte", async () => {
    await writeState(tmp, {
      ...stateWith(["core"]),
      kitFormat: 13,
      ejected: { "src/b.ts": BUTTON_EJECTED, "src/a.ts": LOGIN_EJECTED },
    });
    const first = await readFile(join(tmp, ".gato/state.json"), "utf8");
    const state = await readState(tmp);
    expect(state.ejected).toEqual({
      "src/a.ts": { reason: "custom login", ejectedAt: "2026-11-23" },
      "src/b.ts": { reason: "brand button", ejectedAt: "2026-11-24" },
    });
    await writeState(tmp, state);
    expect(await readFile(join(tmp, ".gato/state.json"), "utf8")).toBe(first);
  });
});

describe("kit state: defaultLocale", () => {
  it("readState reads locales de, en and defaultLocale de from .gato/state.json", async () => {
    await mkdir(join(tmp, ".gato"), { recursive: true });
    await writeFile(
      join(tmp, ".gato/state.json"),
      JSON.stringify({
        gatoVersion: "0.0.0",
        gatoFormat: 13,
        locales: ["de", "en"],
        defaultLocale: "de",
        modules: {},
      }),
    );

    const state = await readState(tmp);

    expect(state.locales).toEqual(["de", "en"]);
    expect(state.defaultLocale).toBe("de");
  });

  it("readState reads a state without defaultLocale and locales en, pl as default pl", async () => {
    await mkdir(join(tmp, ".gato"), { recursive: true });
    await writeFile(
      join(tmp, ".gato/state.json"),
      JSON.stringify({
        gatoVersion: "0.0.0",
        gatoFormat: 13,
        locales: ["en", "pl"],
        modules: {},
      }),
    );

    expect((await readState(tmp)).defaultLocale).toBe("pl");
  });

  it("readState rejects a defaultLocale outside locales", async () => {
    await mkdir(join(tmp, ".gato"), { recursive: true });
    await writeFile(
      join(tmp, ".gato/state.json"),
      JSON.stringify({
        gatoVersion: "0.0.0",
        gatoFormat: 13,
        locales: ["de"],
        defaultLocale: "fr",
        modules: {},
      }),
    );

    await expect(readState(tmp)).rejects.toThrow();
  });

  it("writeState writes the state's defaultLocale de right after locales", async () => {
    await writeState(tmp, {
      kitVersion: "1.2.3",
      kitRepo: "https://example.com/kit.git",
      kitFormat: 13,
      project: { name: "Moj", slug: "moj" },
      locales: ["de", "en"],
      defaultLocale: "de",
      modules: {},
      projectModules: {},
      ejected: {},
    });

    expect(await readFile(join(tmp, ".gato/state.json"), "utf8")).toBe(
      '{\n  "gatoVersion": "1.2.3",\n  "gatoRepo": "https://example.com/kit.git",\n  "gatoFormat": 13,\n  "project": {\n    "name": "Moj",\n    "slug": "moj"\n  },\n  "locales": [\n    "de",\n    "en"\n  ],\n  "defaultLocale": "de",\n  "modules": {},\n  "projectModules": {},\n  "ejected": {}\n}\n',
    );
  });
});
