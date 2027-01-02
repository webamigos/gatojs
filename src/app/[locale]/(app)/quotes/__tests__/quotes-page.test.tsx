import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("../__tests__/quotes-pages-fixture")).pageIntl,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", async () => ({
  ...(await import("../__tests__/quotes-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("../__tests__/quotes-pages-fixture")).registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("../__tests__/quotes-pages-fixture")).session,
}));
vi.mock(
  "@/features/quotes/services/queries/list-quotes-query",
  async () =>
    (await import("../__tests__/quotes-pages-fixture")).queryFiles.quotes,
);
vi.mock(
  "@/features/quotes/services/queries/list-salespeople-query",
  async () =>
    (await import("../__tests__/quotes-pages-fixture")).queryFiles.salespeople,
);
vi.mock(
  "@/features/quotes/services/queries/find-company-option-query",
  async () =>
    (await import("../__tests__/quotes-pages-fixture")).queryFiles.company,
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
  "@/features/quotes/services/commands/archive-quote-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.archiveQuote,
);
vi.mock(
  "@/features/quotes/services/commands/restore-quote-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.restoreQuote,
);

import {
  NORTHWIND_ID,
  prepareBrowser,
  type Locale,
} from "@/features/quotes/components/__tests__/quotes-ui-fixture";
import QuotesPage from "../page";
import {
  NOT_FOUND,
  queries,
  readQueries,
  resetPages,
  showPage,
  signInAs,
  signOut,
  type Person,
} from "./quotes-pages-fixture";

type Search = Record<string, string | string[] | undefined>;

const page = (search: Search = {}, locale: Locale = "en") =>
  QuotesPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(search),
  });

beforeAll(prepareBrowser);

beforeEach(resetPages);

describe("/quotes", () => {
  it.each([
    ["en", "Quotes", "Add a quote", "Settings"],
    ["pl", "Oferty", "Dodaj ofertę", "Ustawienia"],
  ] as const)(
    "has a heading and its links in %s",
    async (locale, title, add, settings) => {
      showPage(await page({}, locale), locale);

      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: add })).toHaveAttribute(
        "href",
        "/quotes/new",
      );
      expect(screen.getByRole("link", { name: settings })).toHaveAttribute(
        "href",
        "/quotes/settings",
      );
    },
  );

  it("shows what the address asks for, also the name of the company", async () => {
    queries.company.mockResolvedValue({
      value: NORTHWIND_ID,
      label: "Northwind Traders",
    });

    showPage(
      await page({ search: "Q/1", archived: "true", companyId: NORTHWIND_ID }),
    );

    expect(queries.quotes.mock.calls).toEqual([
      [
        {
          search: "Q/1",
          archived: "true",
          companyId: "0190a000-0000-7000-8000-000000000301",
        },
      ],
    ]);
    expect(queries.company.mock.calls).toEqual([
      ["0190a000-0000-7000-8000-000000000301"],
    ]);
    expect(screen.getByRole("searchbox")).toHaveValue("Q/1");
    expect(screen.getByPlaceholderText("Every company")).toHaveValue(
      "Northwind Traders",
    );
    expect(
      screen.getByRole("button", { name: "Restore: Q/1/2027" }),
    ).toBeVisible();
  });

  it("does not look for a company that the address does not name", async () => {
    await page({ companyId: "not-an-id" });

    expect(queries.company).not.toHaveBeenCalled();
  });

  it.each<[Person, string[]]>([
    ["owner", ["Settings", "Add a quote", "Archive: Q/1/2027"]],
    ["seller", ["Add a quote", "Archive: Q/1/2027"]],
    ["manager", ["Settings"]],
    ["reader", []],
  ])("gives the %s only what the permissions allow", async (person, names) => {
    signInAs(person);

    showPage(await page());

    expect(screen.getByRole("link", { name: "Q/1/2027" })).toBeVisible();
    expect(
      ["Settings", "Add a quote", "Archive: Q/1/2027"].filter(
        (name) =>
          screen.queryByRole("link", { name }) !== null ||
          screen.queryByRole("button", { name }) !== null,
      ),
    ).toEqual(names);
  });

  it("does not exist for a person who may not see quotes", async () => {
    signInAs("stranger");

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
    expect(readQueries()).toEqual([]);
  });

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(readQueries()).toEqual([]);
  });
});
