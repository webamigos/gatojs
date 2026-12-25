// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkMessageOverrides } from "../../../scripts/lib/architecture/message-overrides";
import { projectLocales } from "../../../scripts/lib/architecture/project-locales";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const { locales } = projectLocales(repoRoot);

describe("checkMessageOverrides", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  const writeJson = (relative: string, value: unknown) => {
    write(relative, JSON.stringify(value));
  };

  const writeOverrides = (overrides: unknown) => {
    write(
      "src/gato.messages.ts",
      `export default ${JSON.stringify(overrides)};\n`,
    );
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "arch-overrides-"));
    writeJson("src/app/messages/pl.json", { common: { save: "Zapisz" } });
    writeJson("src/app/messages/en.json", { common: { save: "Save" } });
    writeJson("src/features/auth/i18n/pl.json", {
      "sign-in-title": "Logowanie",
    });
    writeJson("src/features/auth/i18n/en.json", { "sign-in-title": "Sign in" });
    writeJson("src/features/widgets/i18n/pl.json", {
      invited: "Zaproszono {email}",
    });
    writeJson("src/features/widgets/i18n/en.json", {
      invited: "Invited {email}",
    });
    fs.mkdirSync(path.join(root, "src/features/no-i18n"), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("returns no problems when the project has no overrides file", async () => {
    expect(await checkMessageOverrides(root, ["pl", "en"])).toEqual([]);
  });

  it("returns no problems for a valid overrides file", async () => {
    writeOverrides({
      en: { common: { save: "Store" }, auth: { "sign-in-title": "Log in" } },
      pl: { auth: { "sign-in-title": "Zaloguj się" } },
    });

    expect(await checkMessageOverrides(root, ["pl", "en"])).toEqual([]);
  });

  it("reports a misspelled key prefixed with the overrides file", async () => {
    writeOverrides({ en: { auth: { "sign-in-titel": "x" } } });

    expect(await checkMessageOverrides(root, ["pl", "en"])).toEqual([
      "src/gato.messages.ts: en.auth.sign-in-titel: unknown message key",
    ]);
  });

  it("reports every problem with the file prefix", async () => {
    writeOverrides({
      "not-a-locale": {},
      en: { auth: { "sign-in-titel": "x" } },
    });

    expect(await checkMessageOverrides(root, ["pl", "en"])).toEqual([
      "src/gato.messages.ts: en.auth.sign-in-titel: unknown message key",
      "src/gato.messages.ts: not-a-locale: unknown locale",
    ]);
  });

  it("checks a core message against the shared message files", async () => {
    writeOverrides({ en: { common: { sav: "x" } } });

    expect(await checkMessageOverrides(root, ["pl", "en"])).toEqual([
      "src/gato.messages.ts: en.common.sav: unknown message key",
    ]);
  });

  it("knows a module from its directory on disk without any hard-coded list", async () => {
    writeOverrides({ en: { widgets: { invited: "Welcome {email}" } } });

    expect(await checkMessageOverrides(root, ["pl", "en"])).toEqual([]);
  });

  it("checks placeholders against the module message on disk", async () => {
    writeOverrides({ en: { widgets: { invited: "Welcome {mail}" } } });

    expect(await checkMessageOverrides(root, ["pl", "en"])).toEqual([
      "src/gato.messages.ts: en.widgets.invited: unknown placeholder {mail}; allowed: {email}",
    ]);
  });

  it("does not treat a feature directory without i18n as a namespace", async () => {
    writeOverrides({ en: { "no-i18n": { title: "x" } } });

    expect(await checkMessageOverrides(root, ["pl", "en"])).toEqual([
      "src/gato.messages.ts: en.no-i18n: unknown message key",
    ]);
  });

  it("uses the locales it is given", async () => {
    writeOverrides({ "not-a-locale": {} });

    expect(await checkMessageOverrides(root, ["pl", "not-a-locale"])).toEqual(
      [],
    );
    expect(await checkMessageOverrides(root, ["pl"])).toEqual([
      "src/gato.messages.ts: not-a-locale: unknown locale",
    ]);
  });

  it.each([[{ pl: { auth: { "sign-in-title": "x" } } }], [{ pl: {} }]])(
    "refuses Polish texts in a project without Polish: %j",
    async (texts) => {
      writeOverrides(texts);

      expect(await checkMessageOverrides(root, ["en"])).toEqual([
        "src/gato.messages.ts: pl: unknown locale",
      ]);
    },
  );

  it("accepts a module that has a message file for only some locales", async () => {
    fs.rmSync(path.join(root, "src/features/widgets/i18n/en.json"));
    writeOverrides({ pl: { widgets: { invited: "Witaj {email}" } } });

    expect(await checkMessageOverrides(root, ["pl", "en"])).toEqual([]);
  });

  it("checks shared messages when the project has no features directory", async () => {
    fs.rmSync(path.join(root, "src/features"), { recursive: true });
    writeOverrides({ en: { common: { save: "Store" } } });

    expect(await checkMessageOverrides(root, ["pl", "en"])).toEqual([]);
  });

  it("reports an overrides file that does not export an object", async () => {
    write("src/gato.messages.ts", 'export default "x";\n');

    expect(await checkMessageOverrides(root, ["pl", "en"])).toEqual([
      "src/gato.messages.ts: overrides: must be an object keyed by locale",
    ]);
  });
});

describe("project message overrides", () => {
  it("only name messages that exist", async () => {
    expect(await checkMessageOverrides(repoRoot, locales)).toEqual([]);
  });
});
