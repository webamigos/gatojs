import { afterEach, describe, expect, it, vi } from "vitest";

type RequestConfig = (input: {
  requestLocale: Promise<string | undefined>;
}) => Promise<{
  locale: string;
  messages: Record<string, unknown>;
  timeZone?: string;
}>;

async function loadRequestConfig(
  gatoConfig: { timezone?: string } = {},
): Promise<RequestConfig> {
  vi.resetModules();
  vi.doMock("next-intl/server", () => ({
    getRequestConfig: (config: RequestConfig) => config,
  }));
  vi.doMock("@/i18n/routing", () => ({
    routing: { locales: ["pl", "en"], defaultLocale: "pl" },
  }));
  vi.doMock("@/gato.config", () => ({ default: gatoConfig }));
  vi.doMock("@/server-registry.generated", () => ({
    coreMessages: {
      en: async () => ({ common: { save: "Save" } }),
      pl: async () => ({ common: { save: "Zapisz" } }),
    },
    moduleMessages: { en: [], pl: [] },
    messageNamespaces: [],
    projectMessageOverrides: async () => ({
      default: { pl: { common: { save: "Zachowaj" } } },
    }),
  }));
  return (await import("../request")).default as unknown as RequestConfig;
}

afterEach(() => {
  vi.doUnmock("next-intl/server");
  vi.doUnmock("@/i18n/routing");
  vi.doUnmock("@/gato.config");
  vi.doUnmock("@/server-registry.generated");
});

describe("request config", () => {
  it("falls back to the default locale and loads its overridden messages for an unsupported locale", async () => {
    const config = await loadRequestConfig();

    expect(await config({ requestLocale: Promise.resolve("de") })).toEqual({
      locale: "pl",
      messages: { common: { save: "Zachowaj" } },
      timeZone: "UTC",
    });
  });

  it("falls back to the default locale when no locale is requested", async () => {
    const config = await loadRequestConfig();

    expect(await config({ requestLocale: Promise.resolve(undefined) })).toEqual(
      {
        locale: "pl",
        messages: { common: { save: "Zachowaj" } },
        timeZone: "UTC",
      },
    );
  });

  it("loads the messages of a supported requested locale", async () => {
    const config = await loadRequestConfig();

    expect(await config({ requestLocale: Promise.resolve("en") })).toEqual({
      locale: "en",
      messages: { common: { save: "Save" } },
      timeZone: "UTC",
    });
  });

  it("uses the time zone from the project config for a supported locale", async () => {
    const config = await loadRequestConfig({ timezone: "Europe/Warsaw" });

    expect(await config({ requestLocale: Promise.resolve("en") })).toEqual({
      locale: "en",
      messages: { common: { save: "Save" } },
      timeZone: "Europe/Warsaw",
    });
  });

  it("uses the time zone from the project config when the requested locale falls back", async () => {
    const config = await loadRequestConfig({ timezone: "Europe/Warsaw" });

    expect(await config({ requestLocale: Promise.resolve("de") })).toEqual({
      locale: "pl",
      messages: { common: { save: "Zachowaj" } },
      timeZone: "Europe/Warsaw",
    });
  });

  it("returns the same time zone on a second call", async () => {
    const config = await loadRequestConfig({ timezone: "Europe/Warsaw" });

    await config({ requestLocale: Promise.resolve("pl") });
    const second = await config({ requestLocale: Promise.resolve("pl") });

    expect(second.timeZone).toBe("Europe/Warsaw");
  });
});
