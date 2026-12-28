import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readState } from "../../manifest/state.js";
import { fillLocale, localeMessageFiles } from "../files.js";
import {
  AUTH_EN,
  CORE_EN,
  DEMO_EN,
  NOTES_EN,
  makeLocaleProject,
  put,
  read,
  removeLocaleProjects,
} from "./locale-project.js";

afterEach(async () => {
  await removeLocaleProjects();
});

describe("localeMessageFiles", () => {
  it("lists core and every registered feature with an en.json, none shipped for de", async () => {
    const dir = await makeLocaleProject();
    const state = await readState(dir);

    const files = await localeMessageFiles(dir, state, "de");

    expect(files).toHaveLength(4);
    expect(files).toEqual(
      expect.arrayContaining([
        {
          path: "src/app/messages/de.json",
          source: "src/app/messages/en.json",
          shipped: false,
        },
        {
          path: "src/features/auth/i18n/de.json",
          source: "src/features/auth/i18n/en.json",
          shipped: false,
        },
        {
          path: "src/features/demo/i18n/de.json",
          source: "src/features/demo/i18n/en.json",
          shipped: false,
        },
        {
          path: "src/features/notes/i18n/de.json",
          source: "src/features/notes/i18n/en.json",
          shipped: false,
        },
      ]),
    );
  });

  it("marks the files with a recorded hash as shipped for pl and the project feature as not shipped", async () => {
    const dir = await makeLocaleProject();
    const state = await readState(dir);

    const files = await localeMessageFiles(dir, state, "pl");

    expect(files).toHaveLength(4);
    expect(files).toEqual(
      expect.arrayContaining([
        {
          path: "src/app/messages/pl.json",
          source: "src/app/messages/en.json",
          shipped: true,
        },
        {
          path: "src/features/auth/i18n/pl.json",
          source: "src/features/auth/i18n/en.json",
          shipped: true,
        },
        {
          path: "src/features/demo/i18n/pl.json",
          source: "src/features/demo/i18n/en.json",
          shipped: true,
        },
        {
          path: "src/features/notes/i18n/pl.json",
          source: "src/features/notes/i18n/en.json",
          shipped: false,
        },
      ]),
    );
  });

  it("marks a GatoJS module file for de as shipped when the state records its hash", async () => {
    const dir = await makeLocaleProject({
      extraShipped: {
        "src/features/demo/i18n/de.json": '{ "title": "Demo DE" }\n',
      },
    });
    const state = await readState(dir);

    const files = await localeMessageFiles(dir, state, "de");

    expect(files).toContainEqual({
      path: "src/features/demo/i18n/de.json",
      source: "src/features/demo/i18n/en.json",
      shipped: true,
    });
    expect(files).toContainEqual({
      path: "src/features/auth/i18n/de.json",
      source: "src/features/auth/i18n/en.json",
      shipped: false,
    });
  });
});

describe("fillLocale", () => {
  it("creates every missing de file as a byte copy of its en.json and reports it", async () => {
    const dir = await makeLocaleProject();
    const state = await readState(dir);

    const report = await fillLocale(dir, state, "de");

    expect(await read(dir, "src/app/messages/de.json")).toBe(CORE_EN);
    expect(await read(dir, "src/features/auth/i18n/de.json")).toBe(AUTH_EN);
    expect(await read(dir, "src/features/demo/i18n/de.json")).toBe(DEMO_EN);
    expect(await read(dir, "src/features/notes/i18n/de.json")).toBe(NOTES_EN);
    expect(report).toEqual(
      expect.arrayContaining([
        "created src/app/messages/de.json: translate the whole file",
        "created src/features/auth/i18n/de.json: translate the whole file",
        "created src/features/demo/i18n/de.json: translate the whole file",
        "created src/features/notes/i18n/de.json: translate the whole file",
      ]),
    );
    expect(report).toHaveLength(4);
  });

  it("creates nothing for a feature without en.json or a registered feature missing on disk", async () => {
    const dir = await makeLocaleProject();
    const state = await readState(dir);

    await fillLocale(dir, state, "de");

    await expect(read(dir, "src/features/drafts/i18n/de.json")).rejects.toThrow(
      /ENOENT/,
    );
    await expect(
      read(dir, "src/features/missing/i18n/de.json"),
    ).rejects.toThrow(/ENOENT/);
  });

  it("fills one missing key from English, keeps the translated one, and writes 2-space JSON with a trailing newline", async () => {
    const dir = await makeLocaleProject();
    await put(
      dir,
      "src/features/auth/i18n/de.json",
      '{"sign-in-description":"Melde dich an"}',
    );
    const state = await readState(dir);

    const report = await fillLocale(dir, state, "de");

    expect(await read(dir, "src/features/auth/i18n/de.json")).toBe(
      `{
  "sign-in-title": "Sign in",
  "sign-in-description": "Melde dich an"
}
`,
    );
    expect(report).toContain(
      "filled 1 key in src/features/auth/i18n/de.json: sign-in-title",
    );
  });

  it("reports filled keys in the plural", async () => {
    const dir = await makeLocaleProject();
    await put(dir, "src/features/auth/i18n/de.json", "{}\n");
    const state = await readState(dir);

    const report = await fillLocale(dir, state, "de");

    expect(report).toContain(
      "filled 2 keys in src/features/auth/i18n/de.json: sign-in-title, sign-in-description",
    );
    expect(await read(dir, "src/features/auth/i18n/de.json")).toBe(AUTH_EN);
  });

  it("leaves a complete file untouched and reports nothing for it", async () => {
    const dir = await makeLocaleProject();
    const complete =
      '{"sign-in-title":"Anmelden","sign-in-description":"Melde dich an"}';
    await put(dir, "src/features/auth/i18n/de.json", complete);
    const state = await readState(dir);

    const report = await fillLocale(dir, state, "de");

    expect(await read(dir, "src/features/auth/i18n/de.json")).toBe(complete);
    expect(
      report.filter((line) => line.includes("src/features/auth/i18n/de.json")),
    ).toEqual([]);
  });

  it("never writes a shipped file, even when it lacks a key", async () => {
    const dir = await makeLocaleProject();
    await put(
      dir,
      "src/features/auth/i18n/pl.json",
      '{ "sign-in-title": "Zaloguj się" }\n',
    );
    const state = await readState(dir);

    const report = await fillLocale(dir, state, "pl");

    expect(await read(dir, "src/features/auth/i18n/pl.json")).toBe(
      '{ "sign-in-title": "Zaloguj się" }\n',
    );
    expect(
      report.filter((line) => line.includes("src/features/auth/i18n/pl.json")),
    ).toEqual([]);
  });

  it("skips a shipped de file of a GatoJS module and fills the project's de files", async () => {
    const shippedDemoDe = '{ "title": "Demo DE" }\n';
    const dir = await makeLocaleProject({
      extraShipped: { "src/features/demo/i18n/de.json": shippedDemoDe },
    });
    const state = await readState(dir);

    const report = await fillLocale(dir, state, "de");

    expect(await read(dir, "src/features/demo/i18n/de.json")).toBe(
      shippedDemoDe,
    );
    expect(await read(dir, "src/features/auth/i18n/de.json")).toBe(AUTH_EN);
    expect(report).not.toContain(
      "created src/features/demo/i18n/de.json: translate the whole file",
    );
    expect(
      report.filter((line) => line.includes("src/features/demo/")),
    ).toEqual([]);
  });

  it("does not touch the pl files when filling de", async () => {
    const dir = await makeLocaleProject();
    await put(
      dir,
      "src/features/auth/i18n/pl.json",
      '{ "sign-in-title": "Zaloguj się" }\n',
    );
    const state = await readState(dir);

    await fillLocale(dir, state, "de");

    expect(await read(dir, "src/features/auth/i18n/pl.json")).toBe(
      '{ "sign-in-title": "Zaloguj się" }\n',
    );
  });

  it("fails naming src/app/messages/en.json when the core English file is missing", async () => {
    const dir = await makeLocaleProject();
    await rm(join(dir, "src/app/messages/en.json"));
    const state = await readState(dir);

    await expect(fillLocale(dir, state, "de")).rejects.toThrow(
      "src/app/messages/en.json",
    );
  });
});
