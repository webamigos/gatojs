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
  "@/features/quotes/services/queries/get-form-choices-query",
  async () =>
    (await import("../../__tests__/quotes-pages-fixture")).queryFiles.choices,
);
vi.mock(
  "@/features/quotes/services/queries/list-salespeople-query",
  async () =>
    (await import("../../__tests__/quotes-pages-fixture")).queryFiles
      .salespeople,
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
  "@/features/quotes/services/commands/create-quote-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.createQuote,
);
vi.mock(
  "@/features/quotes/services/commands/update-draft-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.updateDraft,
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
import NewQuotePage from "../page";

const page = (locale: Locale = "en") =>
  NewQuotePage({ params: Promise.resolve({ locale }) });

beforeAll(prepareBrowser);

beforeEach(resetPages);

describe("/quotes/new", () => {
  it.each([
    ["en", "New quote", "Quotes", "Save the draft"],
    ["pl", "Nowa oferta", "Oferty", "Zapisz szkic"],
  ] as const)(
    "has a heading, a way back and the form in %s",
    async (locale, title, back, save) => {
      showPage(await page(locale), locale);

      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: back })).toHaveAttribute(
        "href",
        "/quotes",
      );
      expect(screen.getByRole("button", { name: save })).toBeVisible();
    },
  );

  it.each(["owner", "seller"] as const)(
    "starts with the defaults for the %s",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(screen.getByRole("textbox", { name: /^Valid until/ })).toHaveValue(
        "03/31/2027",
      );
      expect(
        screen.getByRole("combobox", { name: /^Salesperson/ }),
      ).toHaveValue("Olga Owner");
    },
  );

  it.each(["reader", "manager", "stranger"] as const)(
    "does not exist for the %s, who may not edit",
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
