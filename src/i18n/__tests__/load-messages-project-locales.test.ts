import { afterEach, describe, expect, it, vi } from "vitest";
import * as aliasedLocales from "@/i18n/locales.generated";
import type { Locale } from "../config";
import * as projectFile from "../locales.generated";

vi.mock("../locales.generated", () => ({
  locales: ["de", "en"],
  defaultLocale: "de",
}));

const german = "de" as Locale;
const english = "en" as Locale;

async function loadWith(overrides: unknown) {
  const core = {
    de: vi.fn(async () => ({ common: { save: "Speichern" } })),
    en: vi.fn(async () => ({ common: { save: "Save" } })),
    pl: vi.fn(async () => ({ common: { save: "Zapisz" } })),
  };
  const auth = {
    de: vi.fn(async () => ({ "sign-in-title": "Anmelden" })),
    en: vi.fn(async () => ({ "sign-in-title": "Sign in" })),
    pl: vi.fn(async () => ({ "sign-in-title": "Logowanie" })),
  };
  vi.resetModules();
  vi.doMock("@/server-registry.generated", () => ({
    coreMessages: core,
    moduleMessages: {
      de: [{ key: "auth", load: auth.de }],
      en: [{ key: "auth", load: auth.en }],
      pl: [{ key: "auth", load: auth.pl }],
    },
    messageNamespaces: ["auth"],
    projectMessageOverrides: async () => ({ default: overrides }),
  }));
  const { loadMessages } = await import("../load-messages");
  const { MessageOverrideError } = await import("../message-overrides");
  return { loadMessages, MessageOverrideError, core, auth };
}

afterEach(() => {
  vi.doUnmock("@/server-registry.generated");
  vi.resetModules();
});

describe("loadMessages with overrides in a language of the project only", () => {
  it("runs with a generated list that differs from the test list", () => {
    expect(projectFile.locales).toEqual(["de", "en"]);
    expect(aliasedLocales.locales).toEqual(["pl", "en"]);
  });

  it("leaves the English texts alone when German overrides a core text", async () => {
    const { loadMessages } = await loadWith({
      de: { common: { save: "Sichern" } },
    });

    expect(await loadMessages(english)).toEqual({
      common: { save: "Save" },
      auth: { "sign-in-title": "Sign in" },
    });
  });

  it("applies a German override of a core text to the German texts", async () => {
    const { loadMessages } = await loadWith({
      de: { common: { save: "Sichern" } },
    });

    expect(await loadMessages(german)).toEqual({
      common: { save: "Sichern" },
      auth: { "sign-in-title": "Anmelden" },
    });
  });

  it("applies a German override of a module text to the German texts", async () => {
    const { loadMessages } = await loadWith({
      de: { auth: { "sign-in-title": "Einloggen" } },
    });

    expect(await loadMessages(german)).toEqual({
      common: { save: "Speichern" },
      auth: { "sign-in-title": "Einloggen" },
    });
  });

  it("refuses an unknown German key and names only that key", async () => {
    const { loadMessages, MessageOverrideError } = await loadWith({
      de: { common: { save: "Sichern", sav: "x" } },
    });

    const failure = await loadMessages(english).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(MessageOverrideError);
    expect(failure).toMatchObject({
      message:
        "Invalid message overrides in src/gato.messages.ts:\nde.common.sav: unknown message key",
    });
  });

  it("refuses an unknown German key of a module", async () => {
    const { loadMessages, MessageOverrideError } = await loadWith({
      de: { auth: { "sign-in-titel": "x" } },
    });

    const failure = await loadMessages(english).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(MessageOverrideError);
    expect(failure).toMatchObject({
      message:
        "Invalid message overrides in src/gato.messages.ts:\nde.auth.sign-in-titel: unknown message key",
    });
  });
});

describe("the languages that the override check loads", () => {
  it("loads no other language when the overrides name only the requested one", async () => {
    const { loadMessages, core, auth } = await loadWith({
      en: { common: { save: "Keep" } },
    });

    expect(await loadMessages(english)).toEqual({
      common: { save: "Keep" },
      auth: { "sign-in-title": "Sign in" },
    });
    expect(core.de).not.toHaveBeenCalled();
    expect(core.pl).not.toHaveBeenCalled();
    expect(auth.de).not.toHaveBeenCalled();
    expect(auth.pl).not.toHaveBeenCalled();
  });

  it("does not load a language that is neither requested nor overridden", async () => {
    const { loadMessages, core, auth } = await loadWith({
      de: { common: { save: "Sichern" } },
    });

    await loadMessages(english);

    expect(core.pl).not.toHaveBeenCalled();
    expect(auth.pl).not.toHaveBeenCalled();
  });
});

describe("overrides that name no usable language", () => {
  it.each([
    ["null", null],
    ["a string", "x"],
  ])(
    "refuses %s in place of the overrides object",
    async (_name, overrides) => {
      const { loadMessages, MessageOverrideError } = await loadWith(overrides);

      const failure = await loadMessages(english).catch(
        (error: unknown) => error,
      );

      expect(failure).toBeInstanceOf(MessageOverrideError);
      expect(failure).toMatchObject({
        message:
          "Invalid message overrides in src/gato.messages.ts:\noverrides: must be an object keyed by locale",
      });
    },
  );

  it.each([
    [
      "xx",
      "Invalid message overrides in src/gato.messages.ts:\nxx: unknown locale",
    ],
    [
      "constructor",
      "Invalid message overrides in src/gato.messages.ts:\nconstructor: unknown locale",
    ],
  ])("refuses the language %s without texts", async (language, message) => {
    const { loadMessages, MessageOverrideError } = await loadWith({
      [language]: { common: { save: "x" } },
    });

    const failure = await loadMessages(english).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(MessageOverrideError);
    expect(failure).toMatchObject({ message });
  });
});
