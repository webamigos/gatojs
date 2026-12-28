import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { locales } from "../../commands/locales.js";
import {
  STATE_PATH,
  makeLocaleProject,
  put,
  read,
  readJson,
  removeLocaleProjects,
} from "./locale-project.js";

function setLocales(
  projectDir: string,
  codes: string[] | null,
  defaultLocale: string | null = null,
) {
  return locales({ projectDir, codes, defaultLocale, fill: null });
}

function showLocales(projectDir: string) {
  return locales({ projectDir, codes: null, defaultLocale: null, fill: null });
}

function fillLocaleFiles(projectDir: string, code: string) {
  return locales({ projectDir, codes: null, defaultLocale: null, fill: code });
}

async function stateLocales(dir: string) {
  const state = (await readJson(dir, STATE_PATH)) as {
    locales: unknown;
    defaultLocale: unknown;
  };
  return { locales: state.locales, defaultLocale: state.defaultLocale };
}

afterEach(async () => {
  await removeLocaleProjects();
});

describe("gato locales fill: edge cases", () => {
  it("rejects a locale that is not configured and writes no file", async () => {
    const dir = await makeLocaleProject();
    const stateBefore = await read(dir, STATE_PATH);

    await expect(fillLocaleFiles(dir, "fr")).rejects.toThrow(
      'locale "fr" is not in locales: pl, en; add it with npx gato locales',
    );

    await expect(read(dir, "src/app/messages/fr.json")).rejects.toThrow(
      /ENOENT/,
    );
    await expect(read(dir, "src/features/auth/i18n/fr.json")).rejects.toThrow(
      /ENOENT/,
    );
    expect(await read(dir, STATE_PATH)).toBe(stateBefore);
  });

  it("reports only that there is nothing to fill when every de file is complete", async () => {
    const dir = await makeLocaleProject();
    await setLocales(dir, ["de", "en"], "de");

    expect(await fillLocaleFiles(dir, "de")).toEqual(["de: nothing to fill"]);
  });

  it("rejects a malformed de.json naming the file and leaves it unchanged", async () => {
    const dir = await makeLocaleProject();
    await setLocales(dir, ["de", "en"], "de");
    await put(dir, "src/app/messages/de.json", '{ "common": ');

    await expect(fillLocaleFiles(dir, "de")).rejects.toThrow(
      "src/app/messages/de.json is not valid JSON",
    );

    expect(await read(dir, "src/app/messages/de.json")).toBe('{ "common": ');
  });

  it("rejects a malformed en.json naming the file and writes no de file", async () => {
    const dir = await makeLocaleProject();
    await put(dir, "src/app/messages/en.json", "{ not json");

    await expect(setLocales(dir, ["de", "en"], "de")).rejects.toThrow(
      "src/app/messages/en.json is not valid JSON",
    );

    expect(await read(dir, "src/app/messages/en.json")).toBe("{ not json");
    await expect(read(dir, "src/app/messages/de.json")).rejects.toThrow(
      /ENOENT/,
    );
  });

  it("surfaces a read error other than a missing file as that error", async () => {
    const dir = await makeLocaleProject();
    await rm(join(dir, "src/app/messages/en.json"));
    await mkdir(join(dir, "src/app/messages/en.json"));

    const failure = setLocales(dir, ["de", "en"], "de");

    await expect(failure).rejects.toThrow(/EISDIR/);
    await expect(failure).rejects.not.toThrow(/Missing/);
  });
});

describe("gato locales: default, shipped locales and generate output", () => {
  it("--default en without codes keeps the locales, changes the default and does not print the listing", async () => {
    const dir = await makeLocaleProject();

    const output = await setLocales(dir, null, "en");

    expect(await stateLocales(dir)).toEqual({
      locales: ["pl", "en"],
      defaultLocale: "en",
    });
    expect(output).toContain("locales: pl, en (default en)");
    expect(
      output.filter((line) => line.startsWith("shipped by GatoJS:")),
    ).toEqual([]);
  });

  it("keeps the current default when it is still listed and no --default is given", async () => {
    const dir = await makeLocaleProject({ defaultLocale: "en" });

    await setLocales(dir, ["de", "en"]);

    expect(await stateLocales(dir)).toEqual({
      locales: ["de", "en"],
      defaultLocale: "en",
    });
  });

  it("takes the first code as default when the current default is dropped", async () => {
    const dir = await makeLocaleProject();

    await setLocales(dir, ["de", "en"]);

    expect(await stateLocales(dir)).toEqual({
      locales: ["de", "en"],
      defaultLocale: "de",
    });
  });

  it("reports every invalid code in one message joined by a semicolon", async () => {
    const dir = await makeLocaleProject();
    const stateBefore = await read(dir, STATE_PATH);

    await expect(setLocales(dir, ["EN", "en_us"])).rejects.toThrow(
      new Error(
        'invalid locale "EN": use "en"; invalid locale "en_us": use "en-US"',
      ),
    );

    expect(await read(dir, STATE_PATH)).toBe(stateBefore);
  });

  it("rejects a default outside two locales with the full list", async () => {
    const dir = await makeLocaleProject();

    await expect(setLocales(dir, ["de", "en"], "fr")).rejects.toThrow(
      'default locale "fr" is not in locales: de, en',
    );
  });

  it("never scaffolds a shipped locale: a project feature with en.json and no pl.json gets no pl.json", async () => {
    const dir = await makeLocaleProject();
    await rm(join(dir, "src/features/notes/i18n/pl.json"));

    await setLocales(dir, ["pl", "en"], "en");

    await expect(read(dir, "src/features/notes/i18n/pl.json")).rejects.toThrow(
      /ENOENT/,
    );
  });

  it("prints the changed lines from generate", async () => {
    const dir = await makeLocaleProject();

    const output = await setLocales(dir, ["de", "en"], "de");

    expect(output).toContain("changed src/i18n/locales.generated.ts");
    expect(output).toContain("changed src/i18n/messages.generated.ts");
  });

  it("lists shipped by GatoJS: none when no message file has a recorded hash", async () => {
    const dir = await makeLocaleProject({ hashes: { core: {}, demo: {} } });

    expect(await showLocales(dir)).toContain("shipped by GatoJS: none");
  });

  it("ignores shipped files that are not message files and sorts the shipped locales", async () => {
    const dir = await makeLocaleProject({
      hashes: {
        core: {
          "src/app/messages/pl.json": "a".repeat(64),
          "src/features/auth/module.ts": "b".repeat(64),
          "src/app/messages/en.json": "c".repeat(64),
          "package.json": "managed",
        },
        demo: {
          "src/features/demo/module.ts": "d".repeat(64),
          "src/features/demo/i18n/pl.json": "e".repeat(64),
        },
      },
    });

    expect(await showLocales(dir)).toContain("shipped by GatoJS: en, pl");
    await expect(setLocales(dir, ["de", "en"], "de")).resolves.toContain(
      "created src/app/messages/de.json: translate the whole file",
    );
  });
});
