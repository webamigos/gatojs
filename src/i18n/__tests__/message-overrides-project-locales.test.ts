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

function problems(overrides: unknown): string[] {
  return messageOverrideProblems({
    base: {
      en: { auth: { "sign-in-title": "Sign in" } },
      pl: { auth: { "sign-in-title": "Logowanie" } },
    },
    overrides,
    knownNamespaces: ["auth"],
    locales: ["pl", "en"],
  });
}

describe("the lists of a German project under Vitest", () => {
  it("keeps the generated file apart from the test locales", () => {
    expect(projectFile.locales).toEqual(["de", "en"]);
    expect(aliasedLocales.locales).toEqual(["pl", "en"]);
  });
});

describe("messageOverrideProblems in a German project", () => {
  it("accepts overrides in a language of the generated file", () => {
    expect(
      problems(defineMessageOverrides({ de: {} } as MessageOverrides)),
    ).toEqual([]);
  });

  it("accepts a text of a module in a language of the generated file", () => {
    expect(problems({ de: { auth: { "sign-in-title": "Anmelden" } } })).toEqual(
      [],
    );
  });

  it("accepts overrides in a language of the test locales", () => {
    expect(problems({ pl: { auth: { "sign-in-title": "Zaloguj" } } })).toEqual(
      [],
    );
  });

  it("still checks the shape of overrides in a language of the generated file", () => {
    expect(problems({ de: "x" })).toEqual([
      "de: must be an object of messages",
    ]);
  });

  it("refuses a language of neither list", () => {
    expect(problems({ de: {}, "not-a-locale": {} })).toEqual([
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
