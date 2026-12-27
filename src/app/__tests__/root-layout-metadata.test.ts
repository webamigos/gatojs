import { beforeEach, describe, expect, it, vi } from "vitest";

const { configFile, request } = vi.hoisted(() => ({
  configFile: {} as Record<string, unknown>,
  request: { locale: "pl" },
}));

vi.mock("@/gato.config", () => ({ default: configFile }));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Gato Project", slug: "gato-project" },
}));
vi.mock("@/i18n/config", () => ({
  locales: ["pl", "en"],
  defaultLocale: "pl",
}));
vi.mock("@/env", () => ({
  env: { APP_URL: "https://app.example.com", TARGET_ENV: "test" },
}));
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => request.locale),
}));
vi.mock("@/gato.fonts", () => ({ fontVariables: "font-test" }));
vi.mock("@/app/fonts/fonts", () => ({ fontVariables: "font-test" }));

async function loadLayout() {
  vi.resetModules();
  return (await import("../layout")) as Record<string, unknown> & {
    generateMetadata?: () => Promise<unknown>;
  };
}

describe("root layout metadata", () => {
  beforeEach(() => {
    delete configFile.app;
    request.locale = "pl";
  });

  it("exports generateMetadata instead of a static metadata object", async () => {
    const layout = await loadLayout();

    expect(typeof layout.generateMetadata).toBe("function");
    expect(layout).not.toHaveProperty("metadata");
  });

  it("without app settings the title is the creation-time name and metadataBase is APP_URL", async () => {
    const layout = await loadLayout();

    expect(await layout.generateMetadata?.()).toEqual({
      title: { default: "Gato Project", template: "%s · Gato Project" },
      metadataBase: new URL("https://app.example.com"),
    });
  });

  it("app.name replaces the creation-time name and the request locale picks the description", async () => {
    configFile.app = {
      name: "Acme",
      description: { pl: "Opis", en: "Description" },
    };
    request.locale = "en";
    const layout = await loadLayout();

    expect(await layout.generateMetadata?.()).toEqual({
      title: { default: "Acme", template: "%s · Acme" },
      description: "Description",
      metadataBase: new URL("https://app.example.com"),
    });
  });

  it("falls back to the default locale description for a locale without its own text", async () => {
    configFile.app = { name: "Acme", description: { pl: "Opis" } };
    request.locale = "en";
    const layout = await loadLayout();

    expect(await layout.generateMetadata?.()).toMatchObject({
      description: "Opis",
    });
  });

  it("passes the title template, icons and Open Graph image from gato.config.ts", async () => {
    configFile.app = {
      name: "Acme",
      titleTemplate: "Acme | %s",
      icons: { icon: { src: "/icon.png", width: 32, height: 32 } },
      openGraph: { image: { src: "/og.png", width: 1200, height: 630 } },
    };
    const layout = await loadLayout();

    expect(await layout.generateMetadata?.()).toEqual({
      title: { default: "Acme", template: "Acme | %s" },
      metadataBase: new URL("https://app.example.com"),
      icons: { icon: [{ url: "/icon.png", sizes: "32x32" }] },
      openGraph: {
        siteName: "Acme",
        images: [{ url: "/og.png", width: 1200, height: 630, alt: "Acme" }],
      },
    });
  });

  it("keeps the viewport export", async () => {
    const layout = await loadLayout();

    expect(layout.viewport).toEqual({ width: "device-width", initialScale: 1 });
  });
});
