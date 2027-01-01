import { screen, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("../../../__tests__/catalog-pages-fixture")).pageIntl,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", async () => ({
  ...(await import("../../../__tests__/catalog-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("../../../__tests__/catalog-pages-fixture")).registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("../../../__tests__/catalog-pages-fixture")).session,
}));
vi.mock(
  "@/features/catalog/services/queries/get-product-query",
  async () =>
    (await import("../../../__tests__/catalog-pages-fixture")).queryFiles
      .product,
);
vi.mock(
  "@/features/catalog/services/queries/list-units-query",
  async () =>
    (await import("../../../__tests__/catalog-pages-fixture")).queryFiles.units,
);
vi.mock(
  "@/features/catalog/services/queries/list-tax-rates-query",
  async () =>
    (await import("../../../__tests__/catalog-pages-fixture")).queryFiles.rates,
);
vi.mock(
  "@/features/catalog/services/queries/list-product-prices-query",
  async () =>
    (await import("../../../__tests__/catalog-pages-fixture")).queryFiles
      .productPrices,
);
vi.mock(
  "@/features/catalog/services/queries/get-costs-query",
  async () =>
    (await import("../../../__tests__/catalog-pages-fixture")).queryFiles.costs,
);
vi.mock(
  "@/features/catalog/services/commands/set-costs-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/catalog-ui-fixture"))
      .commandFiles.setCosts,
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
  "@/features/catalog/services/commands/create-product-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/catalog-ui-fixture"))
      .commandFiles.createProduct,
);
vi.mock(
  "@/features/catalog/services/commands/update-product-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/catalog-ui-fixture"))
      .commandFiles.updateProduct,
);
vi.mock(
  "@/features/catalog/services/commands/archive-variant-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/catalog-ui-fixture"))
      .commandFiles.archiveVariant,
);
vi.mock(
  "@/features/catalog/services/commands/restore-variant-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/catalog-ui-fixture"))
      .commandFiles.restoreVariant,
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
  DESK,
  LARGE_ID,
  prepareBrowser,
  PRODUCT_ID,
  resetCatalogUi,
  SMALL_ID,
  type Locale,
} from "@/features/catalog/components/__tests__/catalog-ui-fixture";
import type { ProductCosts } from "@/features/catalog/contracts/cost.types";
import {
  queries,
  readQueries,
  resetQueries,
  showPage,
  signInAs,
  signOut,
  type Person,
} from "../../../__tests__/catalog-pages-fixture";
import ProductPage from "../page";

const COSTS: ProductCosts = {
  productId: PRODUCT_ID,
  version: "2027-03-01T10:00:00.123Z",
  currency: "EUR",
  minMarginPercent: "37.91",
  defaultMinMarginPercent: null,
  variants: [
    { variantId: SMALL_ID, code: "DESK-S", name: "Small", cost: "7331.4242" },
    { variantId: LARGE_ID, code: "DESK-L", name: "Large", cost: null },
  ],
};

const page = (locale: Locale = "en") =>
  ProductPage({ params: Promise.resolve({ locale, id: PRODUCT_ID }) });

const costCard = () =>
  screen.queryByRole("region", { name: "Cost and margin" });

beforeAll(prepareBrowser);

beforeEach(() => {
  resetCatalogUi();
  resetQueries();
  queries.product.mockResolvedValue(DESK);
  queries.costs.mockResolvedValue(COSTS);
});

describe("the card of costs on /catalog/products/<id>", () => {
  it.each<Person>(["reader", "editor", "pricer"])(
    "is absent for the %s, and the costs are not even read",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(costCard()).toBeNull();
      expect(document.body).not.toHaveTextContent(/cost|margin|7,?331|37\.91/i);
      expect(readQueries()).toContain("product");
      expect(readQueries()).not.toContain("costs");
    },
  );

  it.each<Person>(["owner", "accountant"])(
    "is a form for the %s, who may see costs and change prices",
    async (person) => {
      signInAs(person);

      showPage(await page());

      const card = within(
        screen.getByRole("region", { name: "Cost and margin" }),
      );
      expect(card.getByRole("textbox", { name: "Cost: Small" })).toHaveValue(
        "7,331.4242",
      );
      expect(card.getByRole("button", { name: "Save" })).toBeVisible();
      expect(queries.costs.mock.calls).toEqual([
        ["0190a000-0000-7000-8000-000000000001"],
      ]);
    },
  );

  it("has only the amounts for a person who may see costs and not change prices", async () => {
    signInAs("auditor");

    showPage(await page());

    expect(costCard()).toHaveTextContent("€7,331.4242");
    expect(costCard()).toHaveTextContent("37.91%");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("has only the amounts for an archived product", async () => {
    signInAs("owner");
    queries.product.mockResolvedValue({
      ...DESK,
      archivedAt: new Date("2027-03-01T03:30:00.000Z"),
    });

    showPage(await page());

    expect(costCard()).toHaveTextContent("€7,331.4242");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("is in the language of the address", async () => {
    signInAs("auditor");

    showPage(await page("pl"), "pl");

    expect(
      screen.getByRole("region", { name: "Koszt i marża" }),
    ).toHaveTextContent("7331,4242 €");
  });

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(readQueries()).toEqual([]);
  });
});
