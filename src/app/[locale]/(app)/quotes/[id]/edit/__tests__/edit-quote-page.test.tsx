import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("../../../__tests__/quotes-pages-fixture")).pageIntl,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", async () => ({
  ...(await import("../../../__tests__/quotes-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("../../../__tests__/quotes-pages-fixture")).registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("../../../__tests__/quotes-pages-fixture")).session,
}));
vi.mock(
  "@/features/quotes/services/queries/get-quote-query",
  async () =>
    (await import("../../../__tests__/quotes-pages-fixture")).queryFiles.quote,
);
vi.mock(
  "@/features/quotes/services/queries/get-form-choices-query",
  async () =>
    (await import("../../../__tests__/quotes-pages-fixture")).queryFiles
      .choices,
);
vi.mock(
  "@/features/quotes/services/queries/list-salespeople-query",
  async () =>
    (await import("../../../__tests__/quotes-pages-fixture")).queryFiles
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

import { DRAFT } from "@/features/quotes/components/__tests__/quote-data";
import {
  prepareBrowser,
  QUOTE_ID,
  type Locale,
} from "@/features/quotes/components/__tests__/quotes-ui-fixture";
import type { QuoteStatus } from "@/features/quotes/contracts/quote-status";
import {
  NOT_FOUND,
  queries,
  readQueries,
  resetPages,
  showPage,
  signInAs,
  signOut,
} from "../../../__tests__/quotes-pages-fixture";
import EditQuotePage from "../page";

const page = (locale: Locale = "en") =>
  EditQuotePage({ params: Promise.resolve({ locale, id: QUOTE_ID }) });

beforeAll(prepareBrowser);

beforeEach(resetPages);

describe("/quotes/<id>/edit", () => {
  it.each([
    ["en", "Change quote Q/1/2027", "Quotes"],
    ["pl", "Zmiana oferty Q/1/2027", "Oferty"],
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

  it.each(["owner", "seller"] as const)(
    "is a form with the saved values for the %s",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(screen.getByRole("combobox", { name: /^Company/ })).toHaveValue(
        "Northwind Traders",
      );
      expect(screen.getByRole("textbox", { name: /^Terms/ })).toHaveValue(
        "Paid in 14 days",
      );
      expect(queries.quote.mock.calls).toEqual([
        ["0190a000-0000-7000-8000-000000000001"],
      ]);
    },
  );

  it("does not exist for an unknown quote", async () => {
    queries.quote.mockResolvedValue(null);

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
  });

  it("sends an archived quote back to its page", async () => {
    queries.quote.mockResolvedValue({
      ...DRAFT,
      archivedAt: new Date("2027-03-01T03:30:00.000Z"),
    });

    await expect(page("pl")).rejects.toThrow(
      "NEXT_REDIRECT pl /quotes/0190a000-0000-7000-8000-000000000001",
    );
  });

  it.each<QuoteStatus>([
    "pending_approval",
    "approved",
    "sent",
    "accepted",
    "rejected",
    "expired",
    "superseded",
  ])("sends a quote that is %s back to its page", async (status) => {
    queries.quote.mockResolvedValue({
      ...DRAFT,
      current: { ...DRAFT.current, status },
    });

    await expect(page()).rejects.toThrow(
      "NEXT_REDIRECT en /quotes/0190a000-0000-7000-8000-000000000001",
    );
  });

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
