import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("next/headers", async () => {
  const { nextHeaders } = await import("./server-request-fixture");
  return nextHeaders;
});
vi.mock("@/i18n/routing", async () => {
  const { nextRouting } = await import("./routing-fixture");
  return nextRouting;
});
vi.mock("next-intl/server", async () => {
  const { nextIntlServer } = await import("./server-request-fixture");
  return nextIntlServer;
});

import { openConnectError } from "./page-fixture";

const NOT_STARTED = {
  en: "The connection could not be started. Start it again from your AI app.",
  pl: "Nie udało się rozpocząć łączenia. Rozpocznij je ponownie w swojej aplikacji AI.",
};

describe("the page about a connection that could not be started", () => {
  it.each(["en", "pl"] as const)(
    "says so to a visitor without a session (%s)",
    async (locale) => {
      const { text } = await openConnectError("", locale);

      expect(text).toContain(NOT_STARTED[locale]);
    },
  );

  it.each([
    ["en", "/en/dashboard", "Go to the app"],
    ["pl", "/dashboard", "Przejdź do aplikacji"],
  ] as const)(
    "has in %s one link, to the app",
    async (locale, address, label) => {
      const { html, text } = await openConnectError(
        "redirect_uri=https://client.example/callback",
        locale,
      );

      expect([...html.matchAll(/<a\b[^>]*href="([^"]*)"/g)]).toEqual([
        expect.objectContaining({ 1: address }),
      ]);
      expect(text).toContain(label);
    },
  );

  it("shows nothing that its address carries", async () => {
    const query = new URLSearchParams({
      error: "client-text-1",
      error_description: "client-text-2 https://client.example/callback",
      redirect_uri: "https://client.example/callback",
      state: "client-text-3",
    });

    const { html, text, buttons } = await openConnectError(query.toString());

    expect(text).toContain(NOT_STARTED.en);
    expect(html).not.toContain("client-text");
    expect(html).not.toContain("client.example");
    expect(html).not.toMatch(/<(form|meta|script)\b/i);
    expect(buttons).toEqual([]);
  });
});
