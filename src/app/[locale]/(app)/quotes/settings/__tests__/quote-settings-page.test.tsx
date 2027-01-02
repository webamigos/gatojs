import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).pageIntl,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).session,
}));
vi.mock(
  "@/features/quotes/services/queries/get-settings-query",
  async () =>
    (await import("../../__tests__/quotes-pages-fixture")).queryFiles.settings,
);
vi.mock("sonner", async () => ({
  toast: (
    await import("@/features/quotes/components/__tests__/quotes-ui-fixture")
  ).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .routing,
);
vi.mock(
  "@/features/quotes/services/commands/update-settings-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.updateSettings,
);

import {
  prepareBrowser,
  type Locale,
} from "@/features/quotes/components/__tests__/quotes-ui-fixture";
import {
  NOT_FOUND,
  readQueries,
  resetPages,
  showPage,
  signInAs,
  signOut,
} from "../../__tests__/quotes-pages-fixture";
import QuoteSettingsPage from "../page";

const page = (locale: Locale = "en") =>
  QuoteSettingsPage({ params: Promise.resolve({ locale }) });

beforeAll(prepareBrowser);

beforeEach(resetPages);

describe("/quotes/settings", () => {
  it.each([
    ["en", "Settings of quotes", "Quotes"],
    ["pl", "Ustawienia ofert", "Oferty"],
  ] as const)(
    "has a heading and a way back in %s",
    async (locale, title, back) => {
      showPage(await page(locale), locale);

      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: back })).toHaveAttribute(
        "href",
        "/quotes",
      );
    },
  );

  it.each(["owner", "manager"] as const)(
    "shows the saved settings to the %s",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(
        screen.getByRole("textbox", { name: /^Discount without an approval/ }),
      ).toHaveValue("7.5");
      expect(screen.getByRole("button", { name: "Save" })).toBeVisible();
    },
  );

  it.each(["seller", "reader", "stranger"] as const)(
    "does not exist for the %s, who may not manage quotes",
    async (person) => {
      signInAs(person);

      await expect(page()).rejects.toMatchObject(NOT_FOUND);
      expect(readQueries()).toEqual([]);
    },
  );

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(readQueries()).toEqual([]);
  });
});
