import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("../../__tests__/catalog-pages-fixture")).pageIntl,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", async () => ({
  ...(await import("../../__tests__/catalog-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("../../__tests__/catalog-pages-fixture")).registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("../../__tests__/catalog-pages-fixture")).session,
}));
vi.mock(
  "@/features/catalog/services/queries/list-products-query",
  async () =>
    (await import("../../__tests__/catalog-pages-fixture")).queryFiles.products,
);
vi.mock("sonner", async () => ({
  toast: (
    await import("@/features/catalog/components/__tests__/catalog-ui-fixture")
  ).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () =>
    (await import("@/features/catalog/components/__tests__/catalog-ui-fixture"))
      .routing,
);
vi.mock(
  "@/features/catalog/services/commands/archive-product-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/catalog-ui-fixture"))
      .commandFiles.archiveProduct,
);
vi.mock(
  "@/features/catalog/services/commands/restore-product-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/catalog-ui-fixture"))
      .commandFiles.restoreProduct,
);

import {
  prepareBrowser,
  PRODUCT_ID,
  resetCatalogUi,
  type Locale,
} from "@/features/catalog/components/__tests__/catalog-ui-fixture";
import {
  queries,
  readQueries,
  resetQueries,
  showPage,
  signInAs,
  signOut,
} from "../../__tests__/catalog-pages-fixture";
import ProductsPage from "../page";

type Search = Record<string, string | string[] | undefined>;

const page = (search: Search = {}, locale: Locale = "en") =>
  ProductsPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(search),
  });

beforeAll(prepareBrowser);

beforeEach(() => {
  resetCatalogUi();
  resetQueries();
  signInAs("owner");
  queries.products.mockResolvedValue({
    items: [
      {
        id: PRODUCT_ID,
        name: "Oak desk",
        codes: ["DESK"],
        unitName: "pcs",
        taxRateName: "Full",
      },
    ],
    totalItems: 1,
    totalPages: 1,
    currentPage: 1,
    pageSize: 50,
  });
});

describe("/catalog/products", () => {
  it.each([
    ["en", "Products", "Add a product", "Catalog settings"],
    ["pl", "Produkty", "Dodaj produkt", "Ustawienia katalogu"],
  ] as const)(
    "has a heading and its links in %s",
    async (locale, title, add, settings) => {
      showPage(await page({}, locale), locale);

      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: add })).toHaveAttribute(
        "href",
        "/catalog/products/new",
      );
      expect(screen.getByRole("link", { name: settings })).toHaveAttribute(
        "href",
        "/catalog/settings",
      );
    },
  );

  it("shows what the address asks for", async () => {
    showPage(await page({ search: "desk", archived: "true" }));

    expect(queries.products.mock.calls).toEqual([
      [{ search: "desk", archived: "true" }],
    ]);
    expect(
      screen.getByRole("searchbox", { name: "Search by code or name" }),
    ).toHaveValue("desk");
    expect(
      screen.getByRole("button", { name: "Restore: Oak desk" }),
    ).toBeInTheDocument();
  });

  it.each(["owner", "editor"] as const)(
    "lets the %s, who may edit, add and archive",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(screen.getByRole("link", { name: "Add a product" })).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Archive: Oak desk" }),
      ).toBeVisible();
    },
  );

  it.each(["reader", "pricer"] as const)(
    "has only the list for the %s, who may not edit",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(screen.getByRole("link", { name: "Oak desk" })).toBeVisible();
      expect(screen.queryByRole("link", { name: "Add a product" })).toBeNull();
      expect(screen.queryByRole("button", { name: /^Archive:/ })).toBeNull();
    },
  );

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(readQueries()).toEqual([]);
  });
});
