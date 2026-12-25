import { afterEach, describe, expect, it, vi } from "vitest";
import * as aliasedLocales from "@/i18n/locales.generated";
import * as projectFile from "../locales.generated";
import {
  defineMessageOverrides,
  messageOverrideProblems,
  type MessageOverrides,
} from "../message-overrides";

vi.mock("../locales.generated", () => ({
  locales: ["de", "en"],
  defaultLocale: "de",
}));

function problems(
  overrides: unknown,
  locales: readonly string[] = ["pl", "en"],
): string[] {
  return messageOverrideProblems({
    base: {
      en: { auth: { "sign-in-title": "Sign in" } },
      pl: { auth: { "sign-in-title": "Logowanie" } },
    },
    overrides,
    knownNamespaces: ["auth"],
    locales,
  });
}

describe("the lists of a German project under Vitest", () => {
  it("keeps the generated file apart from the test locales", () => {
    expect(projectFile.locales).toEqual(["de", "en"]);
    expect(aliasedLocales.locales).toEqual(["pl", "en"]);
  });
});

describe("messageOverrideProblems with the languages it receives", () => {
  it("refuses a language that only the generated file has", () => {
    expect(
      problems(defineMessageOverrides({ de: {} } as MessageOverrides)),
    ).toEqual(["de: unknown locale"]);
    expect(problems({ de: { auth: { "sign-in-title": "Anmelden" } } })).toEqual(
      ["de: unknown locale"],
    );
  });

  it("refuses a language that only the test locales have", () => {
    expect(problems({ pl: {} }, ["de", "en"])).toEqual(["pl: unknown locale"]);
  });

  it("refuses a language of both lists that it does not receive", () => {
    expect(problems({ en: {} }, ["pl"])).toEqual(["en: unknown locale"]);
  });

  it("accepts the texts of a language it receives", () => {
    expect(problems({ pl: { auth: { "sign-in-title": "Zaloguj" } } })).toEqual(
      [],
    );
    expect(
      problems({ de: { auth: { "sign-in-title": "Anmelden" } } }, ["de", "en"]),
    ).toEqual([]);
  });

  it("checks the shape of the overrides in a language it receives", () => {
    expect(problems({ de: "x" }, ["de", "en"])).toEqual([
      "de: must be an object of messages",
    ]);
  });

  it("names every language it does not receive", () => {
    expect(problems({ de: {}, en: {}, "not-a-locale": {} })).toEqual([
      "de: unknown locale",
      "not-a-locale: unknown locale",
    ]);
  });
});

describe("loadMessages in a German project", () => {
  afterEach(() => {
    vi.doUnmock("@/server-registry.generated");
    vi.resetModules();
  });

  async function loadEnglishWith(overrides: unknown) {
    vi.resetModules();
    vi.doMock("@/server-registry.generated", () => ({
      coreMessages: {
        en: async () => ({ common: { save: "Save" } }),
        pl: async () => ({ common: { save: "Zapisz" } }),
      },
      moduleMessages: { en: [], pl: [] },
      messageNamespaces: ["auth"],
      projectMessageOverrides: async () => ({ default: overrides }),
    }));
    const { loadMessages } = await import("../load-messages");
    return loadMessages("en");
  }

  it("accepts an overrides file with a language of the generated file", async () => {
    await expect(loadEnglishWith({ de: {} })).resolves.toEqual({
      common: { save: "Save" },
    });
  });

  it("accepts an overrides file with a language of the test locales", async () => {
    await expect(
      loadEnglishWith({ pl: { common: { save: "Zachowaj" } } }),
    ).resolves.toEqual({ common: { save: "Save" } });
  });

  it("refuses an overrides file with a language of neither list", async () => {
    await expect(loadEnglishWith({ "not-a-locale": {} })).rejects.toMatchObject(
      {
        name: "MessageOverrideError",
        message:
          "Invalid message overrides in src/gato.messages.ts:\nnot-a-locale: unknown locale",
      },
    );
  });
});
