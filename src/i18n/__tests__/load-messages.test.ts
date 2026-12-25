import { afterEach, describe, expect, it, vi } from "vitest";

const authEn = {
  "sign-in-title": "Sign in",
  "sign-in-description": "Use your email",
};
const authPl = {
  "sign-in-title": "Logowanie",
  "sign-in-description": "Użyj adresu e-mail",
};

type Registry = {
  moduleKeys?: string[];
  overrides: unknown;
  hasOverridesFile?: boolean;
};

async function loadWith({
  moduleKeys = ["auth"],
  overrides,
  hasOverridesFile = true,
}: Registry) {
  vi.resetModules();
  vi.doMock("@/server-registry.generated", () => ({
    coreMessages: {
      en: async () => ({ common: { save: "Save" } }),
      pl: async () => ({ common: { save: "Zapisz" } }),
    },
    moduleMessages: {
      en: moduleKeys.map((key) => ({ key, load: async () => authEn })),
      pl: moduleKeys.map((key) => ({ key, load: async () => authPl })),
    },
    messageNamespaces: ["auth"],
    projectMessageOverrides: hasOverridesFile
      ? async () => ({ default: overrides })
      : null,
  }));
  const { loadMessages } = await import("../load-messages");
  const { MessageOverrideError } = await import("../message-overrides");
  return { loadMessages, MessageOverrideError };
}

afterEach(() => {
  vi.doUnmock("@/server-registry.generated");
  vi.unstubAllEnvs();
});

async function loadWithSuccessiveOverrides(versions: unknown[]) {
  const remaining = [...versions];
  vi.resetModules();
  vi.doMock("@/server-registry.generated", () => ({
    coreMessages: {
      en: async () => ({ common: { save: "Save" } }),
      pl: async () => ({ common: { save: "Zapisz" } }),
    },
    moduleMessages: {
      en: [{ key: "auth", load: async () => authEn }],
      pl: [{ key: "auth", load: async () => authPl }],
    },
    messageNamespaces: ["auth"],
    projectMessageOverrides: async () => ({
      default: remaining.length > 1 ? remaining.shift() : remaining[0],
    }),
  }));
  const { loadMessages } = await import("../load-messages");
  const { MessageOverrideError } = await import("../message-overrides");
  return { loadMessages, MessageOverrideError };
}

const brokenOverrides = { en: { auth: { "sign-in-titel": "x" } } };
const firstTitle = { en: { auth: { "sign-in-title": "Log in to Acme" } } };
const secondTitle = { en: { auth: { "sign-in-title": "Enter Acme" } } };

describe("loadMessages", () => {
  it("merges core and module messages and applies the locale's overrides", async () => {
    const { loadMessages } = await loadWith({
      overrides: { en: { auth: { "sign-in-title": "Log in to Acme" } } },
    });

    expect(await loadMessages("en")).toEqual({
      common: { save: "Save" },
      auth: {
        "sign-in-title": "Log in to Acme",
        "sign-in-description": "Use your email",
      },
    });
  });

  it("does not apply one locale's overrides to another locale", async () => {
    const { loadMessages } = await loadWith({
      overrides: { en: { auth: { "sign-in-title": "Log in to Acme" } } },
    });

    expect(await loadMessages("pl")).toEqual({
      common: { save: "Zapisz" },
      auth: authPl,
    });
  });

  it("overrides core messages as well as module messages", async () => {
    const { loadMessages } = await loadWith({
      overrides: { pl: { common: { save: "Zachowaj" } } },
    });

    expect(await loadMessages("pl")).toEqual({
      common: { save: "Zachowaj" },
      auth: authPl,
    });
  });

  it("returns core plus modules when the project has no overrides file", async () => {
    const { loadMessages } = await loadWith({
      overrides: undefined,
      hasOverridesFile: false,
    });

    expect(await loadMessages("en")).toEqual({
      common: { save: "Save" },
      auth: authEn,
    });
  });

  it("returns core plus modules when the overrides file is empty", async () => {
    const { loadMessages } = await loadWith({ overrides: {} });

    expect(await loadMessages("pl")).toEqual({
      common: { save: "Zapisz" },
      auth: authPl,
    });
  });

  it("rejects with MessageOverrideError listing the problem", async () => {
    const { loadMessages, MessageOverrideError } = await loadWith({
      overrides: { en: { auth: { "sign-in-titel": "x" } } },
    });

    const failure = await loadMessages("en").catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MessageOverrideError);
    expect(failure).toMatchObject({
      name: "MessageOverrideError",
      message:
        "Invalid message overrides in src/gato.messages.ts:\nen.auth.sign-in-titel: unknown message key",
    });
  });

  it("rejects for a locale when only another locale has a problem", async () => {
    const { loadMessages } = await loadWith({
      overrides: { en: { auth: { "sign-in-titel": "x" } } },
    });

    await expect(loadMessages("pl")).rejects.toMatchObject({
      name: "MessageOverrideError",
      message:
        "Invalid message overrides in src/gato.messages.ts:\nen.auth.sign-in-titel: unknown message key",
    });
  });

  it("keeps rejecting on every call after a failed check", async () => {
    const { loadMessages } = await loadWith({
      overrides: { en: { auth: { "sign-in-titel": "x" } } },
    });

    await expect(loadMessages("en")).rejects.toThrow(
      "Invalid message overrides",
    );
    await expect(loadMessages("en")).rejects.toThrow(
      "Invalid message overrides",
    );
  });

  it("joins several problems one per line", async () => {
    const { loadMessages } = await loadWith({
      overrides: { "not-a-locale": {}, en: { auth: { "sign-in-titel": "x" } } },
    });

    await expect(loadMessages("en")).rejects.toMatchObject({
      message:
        "Invalid message overrides in src/gato.messages.ts:\nen.auth.sign-in-titel: unknown message key\nnot-a-locale: unknown locale",
    });
  });

  it("rejects an overrides file whose default export is not an object", async () => {
    const { loadMessages } = await loadWith({ overrides: "x" });

    await expect(loadMessages("en")).rejects.toMatchObject({
      name: "MessageOverrideError",
      message:
        "Invalid message overrides in src/gato.messages.ts:\noverrides: must be an object keyed by locale",
    });
  });

  it("accepts an override for a known namespace whose module is disabled", async () => {
    const { loadMessages } = await loadWith({
      moduleKeys: [],
      overrides: { en: { auth: { "sign-in-title": "x" } } },
    });

    expect(await loadMessages("en")).toEqual({ common: { save: "Save" } });
  });

  it("still rejects a module namespace equal to a core key", async () => {
    const { loadMessages } = await loadWith({
      moduleKeys: ["common"],
      overrides: undefined,
      hasOverridesFile: false,
    });

    await expect(loadMessages("en")).rejects.toThrow(
      "i18n namespace collision: common",
    );
  });

  describe("override check caching", () => {
    it("re-runs a failed check in production once the overrides are fixed", async () => {
      vi.stubEnv("NODE_ENV", "production");
      const { loadMessages, MessageOverrideError } =
        await loadWithSuccessiveOverrides([brokenOverrides, firstTitle]);

      const failure = await loadMessages("en").catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(MessageOverrideError);
      expect(await loadMessages("en")).toEqual({
        common: { save: "Save" },
        auth: {
          "sign-in-title": "Log in to Acme",
          "sign-in-description": "Use your email",
        },
      });
    });

    it("re-runs a failed check in development once the overrides are fixed", async () => {
      vi.stubEnv("NODE_ENV", "development");
      const { loadMessages } = await loadWithSuccessiveOverrides([
        brokenOverrides,
        firstTitle,
      ]);

      await expect(loadMessages("en")).rejects.toThrow(
        "Invalid message overrides",
      );
      expect(await loadMessages("en")).toEqual({
        common: { save: "Save" },
        auth: {
          "sign-in-title": "Log in to Acme",
          "sign-in-description": "Use your email",
        },
      });
    });

    it("sees a valid edit to the overrides on the next call outside production", async () => {
      vi.stubEnv("NODE_ENV", "development");
      const { loadMessages } = await loadWithSuccessiveOverrides([
        firstTitle,
        secondTitle,
      ]);

      expect(await loadMessages("en")).toMatchObject({
        auth: { "sign-in-title": "Log in to Acme" },
      });
      expect(await loadMessages("en")).toMatchObject({
        auth: { "sign-in-title": "Enter Acme" },
      });
    });

    it("sees an edit that breaks the overrides on the next call outside production", async () => {
      vi.stubEnv("NODE_ENV", "development");
      const { loadMessages } = await loadWithSuccessiveOverrides([
        firstTitle,
        brokenOverrides,
      ]);

      expect(await loadMessages("en")).toMatchObject({
        auth: { "sign-in-title": "Log in to Acme" },
      });
      await expect(loadMessages("en")).rejects.toMatchObject({
        name: "MessageOverrideError",
        message:
          "Invalid message overrides in src/gato.messages.ts:\nen.auth.sign-in-titel: unknown message key",
      });
    });

    it("keeps the first valid overrides for the life of the process in production", async () => {
      vi.stubEnv("NODE_ENV", "production");
      const { loadMessages } = await loadWithSuccessiveOverrides([
        firstTitle,
        secondTitle,
      ]);

      expect(await loadMessages("en")).toMatchObject({
        auth: { "sign-in-title": "Log in to Acme" },
      });
      expect(await loadMessages("en")).toMatchObject({
        auth: { "sign-in-title": "Log in to Acme" },
      });
    });

    it("loads the overrides once for concurrent first calls in production", async () => {
      vi.stubEnv("NODE_ENV", "production");
      const { loadMessages } = await loadWithSuccessiveOverrides([
        firstTitle,
        secondTitle,
      ]);

      const [first, second] = await Promise.all([
        loadMessages("en"),
        loadMessages("en"),
      ]);

      expect(first).toMatchObject({
        auth: { "sign-in-title": "Log in to Acme" },
      });
      expect(second).toMatchObject({
        auth: { "sign-in-title": "Log in to Acme" },
      });
    });
  });
});
