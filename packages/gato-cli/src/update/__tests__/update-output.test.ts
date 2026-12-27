import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { removeTempDirs } from "../../__tests__/helpers.js";
import {
  NOT_CHECKED_NOTE,
  addProjectModule,
  moduleSource,
} from "../../__tests__/nav-icons-kit.js";
import {
  AUTH_DE_PATH,
  AUTH_EN_PATH,
  AUTH_EN_WITH_NEW_KEY,
  put,
  read,
  useGermanLocale,
} from "../../locales/__tests__/add-update-project.js";
import {
  ALL_TESTS_LINE,
  AUTH_MODULE,
  CORE_ENTRY,
  CORE_ENTRY_LINES,
  NOTES_LINE,
  RESOLVE_LINE,
  TRANSLATE_LINE,
  UNDO_LINE,
  addTestAll,
  breakRegion,
  changeAuthModule,
  changeSchema,
  prepareUpdate,
  putEntries,
  runUpdate,
} from "./update-project.js";

// WHY: every test builds git repos through several subprocesses; on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const HEADER = "Updating GatoJS 0.1.0 → 0.2.0";
const FILLED_LINE = "  filled 1 key in src/features/auth/i18n/de.json: new-key";
const MIGRATE_LINE = "npx prisma migrate dev --name gatojs-0.2.0";

const addNewKey = (kitDir: string) =>
  put(kitDir, AUTH_EN_PATH, AUTH_EN_WITH_NEW_KEY);
const renameTitle = (kitDir: string) =>
  put(
    kitDir,
    AUTH_EN_PATH,
    `{
  "sign-in-title": "Log in",
  "sign-in-description": "Sign in to your account"
}
`,
  );
const oldGermanTitle = (dir: string) =>
  put(
    dir,
    AUTH_DE_PATH,
    `{
  "sign-in-title": "Sign in",
  "sign-in-description": "Melden Sie sich an"
}
`,
  );
const ownAuthModule = (dir: string) =>
  put(dir, AUTH_MODULE, 'export default { key: "auth", local: true };\n');

const everything = {
  base: [addTestAll],
  target: [putEntries(CORE_ENTRY), addNewKey, changeSchema],
  project: [useGermanLocale],
};
const EVERYTHING_FILES = [
  HEADER,
  "  updated        prisma/schema/auth.prisma",
  "  updated        src/features/auth/i18n/en.json",
];
const EVERYTHING_SUMMARY = [
  "Texts to translate:",
  FILLED_LINE,
  "Breaking changes since 0.1.0:",
  "  0.2.0 core: A changed.",
  "    To do: Do B.",
  NOTES_LINE,
  "Next steps:",
  MIGRATE_LINE,
  TRANSLATE_LINE,
  ALL_TESTS_LINE,
];

afterEach(async () => {
  await removeTempDirs();
});

describe("the end of the output of gato update", () => {
  it("comes after npm install: texts, breaking changes, release notes, next steps, the tests last", async () => {
    const setup = await prepareUpdate(everything);

    const { lines, exitCode, commands } = await runUpdate(setup, {
      npm: async (log) => log("NPM"),
    });

    expect(exitCode).toBe(0);
    expect(commands).toEqual(["npm install"]);
    expect(lines).toEqual([...EVERYTHING_FILES, "NPM", ...EVERYTHING_SUMMARY]);
  });

  it("lists new variables among the next steps", async () => {
    const setup = await prepareUpdate({
      modules: ["demo"],
      target: [
        async (kitDir) => {
          const path = "gato/modules/demo.json";
          const text = await read(kitDir, path);
          await put(
            kitDir,
            path,
            text.replace(
              '{ "name": "DEMO_TOKEN", "example": "{{projectSlug}}_demo_" },',
              '{ "name": "DEMO_TOKEN", "example": "{{projectSlug}}_demo_" }, { "name": "DEMO_EXTRA", "example": "x" },',
            ),
          );
        },
      ],
    });

    const { lines } = await runUpdate(setup);

    expect(lines).toEqual([
      HEADER,
      "  no file changes",
      NOTES_LINE,
      "Next steps:",
      "New variables in .env.example: DEMO_EXTRA; add them to .env",
    ]);
  });

  it("asks for a translation also when only an old English copy was found", async () => {
    const setup = await prepareUpdate({
      target: [renameTitle],
      project: [useGermanLocale, oldGermanTitle],
    });

    const { lines } = await runUpdate(setup);

    expect(lines).toEqual([
      HEADER,
      "  updated        src/features/auth/i18n/en.json",
      "Texts to translate:",
      "  old English in src/features/auth/i18n/de.json: sign-in-title",
      NOTES_LINE,
      "Next steps:",
      TRANSLATE_LINE,
    ]);
  });

  it("ends with the release notes when there is no next step", async () => {
    const setup = await prepareUpdate({ target: [changeAuthModule] });

    const { lines } = await runUpdate(setup);

    expect(lines).toEqual([
      HEADER,
      "  updated        src/features/auth/module.ts",
      NOTES_LINE,
    ]);
  });

  it("comes after the notes of generate and npm install", async () => {
    const setup = await prepareUpdate({
      target: [changeAuthModule],
      project: [
        (dir) => addProjectModule(dir, "invoices", moduleSource("receipt")),
      ],
    });

    const { lines, exitCode } = await runUpdate(setup, {
      npm: async (log) => log("NPM"),
    });

    expect(exitCode).toBe(0);
    expect(lines).toEqual([
      HEADER,
      "  updated        src/features/auth/module.ts",
      NOT_CHECKED_NOTE,
      "NPM",
      NOTES_LINE,
    ]);
  });

  it("starts the next steps with npm install when it was skipped and gato-cli has a new range", async () => {
    const setup = await prepareUpdate(everything);

    const { lines, commands } = await runUpdate(setup, {
      install: false,
      cliVersion: "0.21.0",
    });

    expect(commands).toEqual([]);
    expect(lines.slice(lines.indexOf("Next steps:"))).toEqual([
      "Next steps:",
      "Run npm install: package.json now asks for gato-cli ^0.21.0 and package-lock.json does not yet",
      MIGRATE_LINE,
      TRANSLATE_LINE,
      ALL_TESTS_LINE,
    ]);
  });

  it("is printed whole before the error when npm install fails", async () => {
    const setup = await prepareUpdate(everything);
    const cause = new Error("npm install exited with code 1");

    const { lines, error } = await runUpdate(setup, {
      npm: async () => {
        throw cause;
      },
    });

    expect(error?.message).toBe(
      "Updated to GatoJS 0.2.0, but npm install failed. Run: npm install",
    );
    expect(error?.cause).toBe(cause);
    expect(lines).toEqual([...EVERYTHING_FILES, ...EVERYTHING_SUMMARY]);
  });

  it("keeps the breaking changes and the release notes when generate fails, without next steps", async () => {
    const setup = await prepareUpdate({
      ...everything,
      project: [useGermanLocale, breakRegion],
    });

    const { lines, error, commands } = await runUpdate(setup);

    expect(error?.message).toBe(
      "Updated to GatoJS 0.2.0, but generate failed. Run: npm install, then npm run gato -- generate",
    );
    expect(commands).toEqual([]);
    const start = lines.indexOf("Breaking changes since 0.1.0:");
    expect(lines.slice(start)).toEqual([...CORE_ENTRY_LINES, NOTES_LINE]);
    expect(lines).not.toContain("Next steps:");
  });

  it("puts the breaking changes and the release notes before the instruction about conflicts", async () => {
    const setup = await prepareUpdate({
      base: [addTestAll],
      target: [putEntries(CORE_ENTRY), changeAuthModule, changeSchema],
      project: [ownAuthModule],
    });

    const { lines, exitCode, commands } = await runUpdate(setup);

    expect(exitCode).toBe(1);
    expect(commands).toEqual([]);
    expect(lines).toEqual([
      HEADER,
      "  updated        prisma/schema/auth.prisma",
      "  conflict       src/features/auth/module.ts",
      ...CORE_ENTRY_LINES,
      NOTES_LINE,
      RESOLVE_LINE,
      UNDO_LINE,
    ]);
  });

  it("is whole when a file needs a decision, and the exit code is 1", async () => {
    const setup = await prepareUpdate({
      ...everything,
      target: [...everything.target, changeAuthModule],
      project: [useGermanLocale, (dir) => rm(join(dir, AUTH_MODULE))],
    });

    const { lines, exitCode } = await runUpdate(setup);

    expect(exitCode).toBe(1);
    expect(lines).toEqual([
      ...EVERYTHING_FILES,
      "  needs decision src/features/auth/module.ts (deleted in the project, changed in GatoJS)",
      ...EVERYTHING_SUMMARY,
    ]);
  });

  it("says nothing but the version when the project is already on it", async () => {
    const setup = await prepareUpdate(everything);
    await put(
      setup.dir,
      ".gato/state.json",
      (await read(setup.dir, ".gato/state.json")).replace(
        '"gatoVersion": "0.1.0"',
        '"gatoVersion": "0.2.0"',
      ),
    );

    const { lines, exitCode } = await runUpdate(setup);

    expect(exitCode).toBe(0);
    expect(lines).toEqual(["Project is already on GatoJS 0.2.0"]);
  });

  it("with --dry-run lists texts and breaking changes but no next steps", async () => {
    const setup = await prepareUpdate(everything);

    const { lines, commands } = await runUpdate(setup, { dryRun: true });

    expect(commands).toEqual([]);
    expect(lines).toEqual([
      "Update plan for GatoJS 0.1.0 → 0.2.0 (project not changed)",
      "  updated        prisma/schema/auth.prisma",
      "  updated        src/features/auth/i18n/en.json",
      "Texts to translate:",
      "  would fill 1 key in src/features/auth/i18n/de.json: new-key",
      ...CORE_ENTRY_LINES,
      NOTES_LINE,
    ]);
  });
});
