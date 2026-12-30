// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkI18nMessages } from "../../../scripts/lib/architecture/i18n-messages";
import { projectLocales } from "../../../scripts/lib/architecture/project-locales";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const { locales } = projectLocales(repoRoot);

describe("checkI18nMessages", () => {
  let root: string;

  const writeMessages = (
    directory: string,
    byLocale: Record<string, unknown>,
  ) => {
    fs.mkdirSync(path.join(root, directory), { recursive: true });
    for (const [locale, messages] of Object.entries(byLocale)) {
      fs.writeFileSync(
        path.join(root, directory, `${locale}.json`),
        JSON.stringify(messages),
      );
    }
  };

  const writeModule = (byLocale: Record<string, unknown>) =>
    writeMessages("src/features/x/i18n", byLocale);

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "i18n-messages-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  describe("variables and tags", () => {
    it("reports a misspelt variable in both languages", () => {
      writeModule({
        pl: { a: { b: "Witaj {naem}" } },
        en: { a: { b: "Hello {name}" } },
      });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([
        "src/features/x/i18n/pl.json: a.b: {name} is missing, en has it",
        "src/features/x/i18n/en.json: a.b: {naem} is missing, pl has it",
      ]);
    });

    it.each([
      ["in another order", "{b} i {a}", "{a} and {b}"],
      ["used twice in one language", "{a}, {b}, {a}", "{a} and {b}"],
      ["with a format in one language", "{a, number} {b}", "{a} {b}"],
      ["with no variable at all", "Zapisz", "Save"],
    ])("accepts the same variables %s", (_name, pl, en) => {
      writeModule({ pl: { a: pl }, en: { a: en } });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([]);
    });

    it.each([
      [
        "a plural branch",
        "{count, plural, one {# plik} few {# pliki} many {# plików} other {# pliku}}",
        "{count, plural, one {# file} other {# files of {name}}}",
      ],
      ["a tag", "<b>Witaj</b>", "<b>Hello {name}</b>"],
      [
        "a select branch",
        "{kind, select, a {Tak} other {Nie}}",
        "{kind, select, a {Yes {name}} other {No}}",
      ],
    ])("counts a variable that is only inside %s", (_name, pl, en) => {
      writeModule({ pl: { a: pl }, en: { a: en } });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([
        "src/features/x/i18n/pl.json: a: {name} is missing, en has it",
      ]);
    });

    it("reports a missing rich-text tag", () => {
      writeModule({
        pl: { a: "regulamin" },
        en: { a: "<link>terms</link>" },
      });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([
        "src/features/x/i18n/pl.json: a: <link> is missing, en has it",
      ]);
    });

    it("does not take a variable for a tag of the same name", () => {
      writeModule({ pl: { a: "{link}" }, en: { a: "<link>terms</link>" } });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([
        "src/features/x/i18n/pl.json: a: <link> is missing, en has it",
        "src/features/x/i18n/en.json: a: {link} is missing, pl has it",
      ]);
    });

    it("names the first language in the given order that has the variable", () => {
      writeModule({
        pl: { a: "Witaj" },
        de: { a: "Hallo {name}" },
        en: { a: "Hello {name}" },
      });
      expect(checkI18nMessages(root, ["pl", "en", "de"])).toEqual([
        "src/features/x/i18n/pl.json: a: {name} is missing, en has it",
      ]);
      expect(checkI18nMessages(root, ["pl", "de", "en"])).toEqual([
        "src/features/x/i18n/pl.json: a: {name} is missing, de has it",
      ]);
    });

    it("finds a variable that only the last language has", () => {
      writeModule({
        pl: { a: "Witaj" },
        en: { a: "Hello" },
        de: { a: "Hallo {name}" },
      });
      expect(checkI18nMessages(root, ["pl", "en", "de"])).toEqual([
        "src/features/x/i18n/pl.json: a: {name} is missing, de has it",
        "src/features/x/i18n/en.json: a: {name} is missing, de has it",
      ]);
    });
  });

  describe("a text that is not a valid ICU message", () => {
    it("is the only finding for the key", () => {
      writeModule({ pl: { a: "Zapisz {" }, en: { a: "Save" } });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([
        "src/features/x/i18n/pl.json: a: not a valid ICU message",
      ]);
    });

    it("is not told about the variables that it misses", () => {
      writeModule({ pl: { a: "Zapisz {" }, en: { a: "Save {name}" } });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([
        "src/features/x/i18n/pl.json: a: not a valid ICU message",
      ]);
    });

    it("does not stop the comparison of the other languages", () => {
      writeModule({
        pl: { a: "Zapisz {" },
        en: { a: "Save {name}" },
        de: { a: "Speichern" },
      });
      expect(checkI18nMessages(root, ["pl", "en", "de"])).toEqual([
        "src/features/x/i18n/pl.json: a: not a valid ICU message",
        "src/features/x/i18n/de.json: a: {name} is missing, en has it",
      ]);
    });

    it("is reported in an English copy too", () => {
      writeModule({ pl: { a: "Save {" }, en: { a: "Save {" } });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([
        "src/features/x/i18n/pl.json: a: not a valid ICU message",
        "src/features/x/i18n/en.json: a: not a valid ICU message",
      ]);
    });

    it("covers a plural without the form other", () => {
      writeModule({
        pl: { a: "{count, plural, one {# plik}}" },
        en: { a: "{count, plural, one {# file} other {# files}}" },
      });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([
        "src/features/x/i18n/pl.json: a: not a valid ICU message",
      ]);
    });
  });

  describe("plural forms", () => {
    const englishFiles = "{count, plural, one {# file} other {# files}}";

    it("reports the Polish forms few and many", () => {
      writeModule({
        pl: { a: { b: "{count, plural, one {# plik} other {# pliku}}" } },
        en: { a: { b: englishFiles } },
      });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([
        "src/features/x/i18n/pl.json: a.b: {count} has no plural form few, many",
      ]);
    });

    it("accepts a Polish plural with every form", () => {
      writeModule({
        pl: {
          a: "{count, plural, one {# plik} few {# pliki} many {# plików} other {# pliku}}",
        },
        en: { a: englishFiles },
      });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([]);
    });

    it("does not take an exact case for a form", () => {
      writeModule({
        pl: { a: "{count, plural, =0 {brak} one {#} few {#} other {#}}" },
        en: { a: englishFiles },
      });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([
        "src/features/x/i18n/pl.json: a: {count} has no plural form many",
      ]);
    });

    it("does not take the exact case =1 for the form one", () => {
      writeModule({
        en: { a: "{count, plural, =1 {a file} other {# files}}" },
      });
      expect(checkI18nMessages(root, ["en"])).toEqual([
        "src/features/x/i18n/en.json: a: {count} has no plural form one",
      ]);
    });

    it("checks English itself", () => {
      writeModule({
        pl: {
          a: "{count, plural, one {# plik} few {# pliki} many {# plików} other {# pliku}}",
        },
        en: { a: "{count, plural, other {# files}}" },
      });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([
        "src/features/x/i18n/en.json: a: {count} has no plural form one",
      ]);
    });

    it.each([
      [
        "a select branch",
        "{kind, select, a {{count, plural, one {#} other {#}}} other {}}",
        "{kind, select, a {{count, plural, one {# x} other {# y}}} other {}}",
      ],
      [
        "a tag",
        "<b>{count, plural, one {#} other {#}}</b>",
        "<b>{count, plural, one {# x} other {# y}}</b>",
      ],
      [
        "another plural",
        "{n, plural, one {a} few {b} many {c} other {{count, plural, one {#} other {#}}}}",
        "{n, plural, one {a} other {{count, plural, one {#} other {#}}}}",
      ],
    ])("checks a plural inside %s", (_name, pl, en) => {
      writeModule({ pl: { a: pl }, en: { a: en } });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([
        "src/features/x/i18n/pl.json: a: {count} has no plural form few, many",
      ]);
    });

    it("reads selectordinal with the ordinal rules of the language", () => {
      writeModule({
        pl: { a: "{n, selectordinal, other {#.}}" },
        en: { a: "{n, selectordinal, one {#st} other {#th}}" },
      });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([
        "src/features/x/i18n/en.json: a: {n} has no plural form two, few",
      ]);
    });

    it("does not ask Spanish for the form of millions", () => {
      writeModule({
        es: { a: "{count, plural, one {# archivo} other {# archivos}}" },
        en: { a: englishFiles },
      });
      expect(checkI18nMessages(root, ["es", "en"])).toEqual([]);
    });

    it("lists the forms in the fixed order", () => {
      writeModule({ ar: { a: "{count, plural, other {#}}" } });
      expect(checkI18nMessages(root, ["ar"])).toEqual([
        "src/features/x/i18n/ar.json: a: {count} has no plural form zero, one, two, few, many",
      ]);
    });

    it("works with a region in the language code", () => {
      writeModule({
        "pt-BR": {
          a: "{count, plural, one {# arquivo} other {# arquivos}}",
          b: "{count, plural, other {# arquivos}}",
          c: "Olá",
        },
        en: { a: englishFiles, b: englishFiles, c: "Hello {name}" },
      });
      expect(checkI18nMessages(root, ["pt-BR", "en"])).toEqual([
        "src/features/x/i18n/pt-BR.json: b: {count} has no plural form one",
        "src/features/x/i18n/pt-BR.json: c: {name} is missing, en has it",
      ]);
    });
  });

  describe("an English copy", () => {
    const english = "{count, plural, one {# file} other {# files}}";
    const czech = "{count, plural, one {# soubor} other {# souborů}}";

    it("has no plural finding in another language", () => {
      writeModule({ cs: { a: english }, en: { a: english } });
      expect(checkI18nMessages(root, ["cs", "en"])).toEqual([]);
    });

    it("stops being a copy when it is translated", () => {
      writeModule({ cs: { a: czech }, en: { a: english } });
      expect(checkI18nMessages(root, ["cs", "en"])).toEqual([
        "src/features/x/i18n/cs.json: a: {count} has no plural form few",
      ]);
    });

    it("is recognized when English is not a language of the project", () => {
      writeModule({
        cs: { a: english, b: czech },
        en: { a: english, b: english },
      });
      expect(checkI18nMessages(root, ["cs"])).toEqual([
        "src/features/x/i18n/cs.json: b: {count} has no plural form few",
      ]);
    });

    it("is recognized only under the same key", () => {
      writeModule({
        cs: { a: english },
        en: { a: "Files: {count}", b: english },
      });
      expect(checkI18nMessages(root, ["cs", "en"])).toEqual([
        "src/features/x/i18n/cs.json: a: {count} has no plural form few",
      ]);
    });

    it("is recognized only in the same directory", () => {
      writeMessages("src/app/messages", { en: { a: english } });
      writeModule({ cs: { a: english } });
      expect(checkI18nMessages(root, ["cs"])).toEqual([
        "src/features/x/i18n/cs.json: a: {count} has no plural form few",
      ]);
    });

    it("still needs the variables of the other languages", () => {
      writeModule({
        cs: { a: english },
        en: { a: english },
        de: {
          a: "{count, plural, one {# Datei} other {# Dateien}} von {name}",
        },
      });
      expect(checkI18nMessages(root, ["cs", "en", "de"])).toEqual([
        "src/features/x/i18n/cs.json: a: {name} is missing, de has it",
        "src/features/x/i18n/en.json: a: {name} is missing, de has it",
      ]);
    });

    it("does not excuse English that lacks a form", () => {
      const incomplete = "{count, plural, other {# files}}";
      writeModule({ cs: { a: incomplete }, en: { a: incomplete } });
      expect(checkI18nMessages(root, ["cs", "en"])).toEqual([
        "src/features/x/i18n/en.json: a: {count} has no plural form one",
      ]);
    });
  });

  describe("what is left out", () => {
    it("compares variables only among the listed languages", () => {
      writeModule({
        cs: { a: "Ahoj" },
        de: { a: "Hallo" },
        en: { a: "Hello {name}" },
      });
      expect(checkI18nMessages(root, ["cs", "de"])).toEqual([]);
    });

    it("says nothing about a missing key", () => {
      writeModule({ pl: { a: "Witaj {name}" }, en: { b: "Hello {other}" } });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([]);
    });

    it("says nothing about a missing file", () => {
      writeModule({ pl: { a: "Witaj {name}" } });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([]);
    });

    it("still checks the plural of a text whose English file is missing", () => {
      writeModule({
        pl: { a: "{count, plural, one {# plik} other {# pliku}}" },
      });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([
        "src/features/x/i18n/pl.json: a: {count} has no plural form few, many",
      ]);
    });

    it("skips a value that is not a string", () => {
      writeModule({
        pl: { a: ["{x", "{count, plural, other {#}}"], b: null, c: 7 },
        en: { a: "{name}", b: "{name}", c: "{name}" },
      });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([]);
    });

    it("skips a module without messages and a project without any", () => {
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([]);
      fs.mkdirSync(path.join(root, "src/features/no-i18n"), {
        recursive: true,
      });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([]);
    });
  });

  describe("the order of the findings", () => {
    it("is the shared directory, then modules by name, then languages, then keys", () => {
      writeMessages("src/features/b/i18n", {
        pl: { k: "{p}" },
        en: { k: "x" },
      });
      writeMessages("src/features/a/i18n", {
        pl: { z: "x", c: { b: "x", a: "x" }, m: "{p}" },
        en: { z: "{e}", c: { b: "{e}", a: "{e}" }, m: "x" },
      });
      writeMessages("src/app/messages", { pl: { k: "x" }, en: { k: "{e}" } });
      expect(checkI18nMessages(root, ["en", "pl"])).toEqual([
        "src/app/messages/pl.json: k: {e} is missing, en has it",
        "src/features/a/i18n/en.json: m: {p} is missing, pl has it",
        "src/features/a/i18n/pl.json: c.a: {e} is missing, en has it",
        "src/features/a/i18n/pl.json: c.b: {e} is missing, en has it",
        "src/features/a/i18n/pl.json: z: {e} is missing, en has it",
        "src/features/b/i18n/en.json: k: {p} is missing, pl has it",
      ]);
    });

    it("is missing variables first, then plurals as they stand in the text", () => {
      writeModule({
        pl: {
          a: "{z, plural, one {#} other {#}} {y, plural, one {#} few {#} other {#}}",
        },
        en: {
          a: "{y, plural, one {#} other {#}} {z, plural, one {#} other {#}} {name}",
        },
      });
      expect(checkI18nMessages(root, ["pl", "en"])).toEqual([
        "src/features/x/i18n/pl.json: a: {name} is missing, en has it",
        "src/features/x/i18n/pl.json: a: {z} has no plural form few, many",
        "src/features/x/i18n/pl.json: a: {y} has no plural form many",
      ]);
    });
  });
});

describe("the translations of this repository", () => {
  it("have the same variables and every plural form in each language", () => {
    expect(checkI18nMessages(repoRoot, locales)).toEqual([]);
  });
});
