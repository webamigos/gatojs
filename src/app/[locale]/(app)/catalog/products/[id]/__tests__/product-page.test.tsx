import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
  commands,
  DESK,
  OLD_RATE_ID,
  prepareBrowser,
  PRODUCT_ID,
  resetCatalogUi,
  shownLines,
  type Locale,
} from "@/features/catalog/components/__tests__/catalog-ui-fixture";
import { answerQuestion } from "@/test/confirm-dialog";
import {
  NOT_FOUND,
  queries,
  readQueries,
  resetQueries,
  showPage,
  signInAs,
  signOut,
} from "../../../__tests__/catalog-pages-fixture";
import ProductPage from "../page";

const ARCHIVED = {
  ...DESK,
  archivedAt: new Date("2027-03-01T03:30:00.000Z"),
};

const page = (locale: Locale = "en") =>
  ProductPage({ params: Promise.resolve({ locale, id: PRODUCT_ID }) });

function expectOnlyData(): void {
  expect(screen.getByText("DESK")).toBeInTheDocument();
  expect(screen.getByText("pcs")).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetCatalogUi();
  resetQueries();
  signInAs("owner");
  queries.product.mockResolvedValue(DESK);
});

describe("/catalog/products/<id>", () => {
  it("has the name as its heading and a way back to the list", async () => {
    showPage(await page());

    expect(
      screen.getByRole("heading", { level: 1, name: "Oak desk" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Products" })).toHaveAttribute(
      "href",
      "/catalog/products",
    );
    expect(queries.product.mock.calls).toEqual([
      ["0190a000-0000-7000-8000-000000000001"],
    ]);
  });

  it("does not exist when the query finds no product", async () => {
    queries.product.mockResolvedValue(null);

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
  });

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(readQueries()).toEqual([]);
  });

  it.each(["owner", "editor"] as const)(
    "is a form for the %s, who may edit",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(screen.getByRole("textbox", { name: /^Name/ })).toHaveValue(
        "Oak desk",
      );
      expect(screen.getByRole("button", { name: "Save" })).toBeVisible();
      expect(screen.queryByText(/^Archived on/)).toBeNull();
    },
  );

  it("keeps an archived tax rate that is not in the list of rates", async () => {
    queries.product.mockResolvedValue({
      ...DESK,
      taxRate: { id: OLD_RATE_ID, name: "Former" },
    });

    showPage(await page());

    expect(screen.getByRole("combobox", { name: /^Tax rate/ })).toHaveValue(
      "Former",
    );
  });

  it.each(["reader", "pricer"] as const)(
    "has only the data for the %s, who may not edit",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expectOnlyData();
      expect(screen.queryByRole("button")).toBeNull();
    },
  );

  it("archives this product after a question", async () => {
    const user = userEvent.setup();
    showPage(await page());

    await user.click(screen.getByRole("button", { name: "Archive: Oak desk" }));
    await answerQuestion("Archive this record?", "Archive");

    await waitFor(() => expect(commands.archiveProduct).toHaveBeenCalledOnce());
    expect(commands.archiveProduct.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000001",
    });
  });
});

describe("the card of prices on /catalog/products/<id>", () => {
  const prices = () =>
    shownLines(screen.getByRole("region", { name: "Prices" }));

  it.each(["owner", "reader"] as const)(
    "shows the %s the prices in all lists, with a link to each",
    async (person) => {
      signInAs(person);
      queries.productPrices.mockResolvedValue([
        {
          priceListId: "0190a000-0000-7000-8000-000000000101",
          priceListName: "Standard",
          currency: "EUR",
          variants: [
            {
              code: "DESK",
              name: null,
              steps: [
                { minQuantity: "0", unitPrice: "1.2" },
                { minQuantity: "100", unitPrice: "1.05" },
              ],
            },
          ],
        },
      ]);

      showPage(await page());

      expect(prices()).toEqual([
        "Prices",
        "Standard",
        "DESK",
        "€1.20",
        "from 100: €1.05",
      ]);
      expect(screen.getByRole("link", { name: "Standard" })).toHaveAttribute(
        "href",
        "/catalog/price-lists/0190a000-0000-7000-8000-000000000101",
      );
      expect(queries.productPrices.mock.calls).toEqual([
        ["0190a000-0000-7000-8000-000000000001"],
      ]);
    },
  );

  it("says that no list has the product, also an archived one", async () => {
    queries.product.mockResolvedValue(ARCHIVED);

    showPage(await page());

    expect(prices()).toEqual(["Prices", "No price list has this product."]);
  });
});

describe("/catalog/products/<id> of an archived product", () => {
  beforeEach(() => {
    queries.product.mockResolvedValue(ARCHIVED);
  });

  it("has only the data, and the day in the time zone of the organization", async () => {
    showPage(await page());

    expectOnlyData();
    expect(screen.getByText(/^Archived on 2\/28\/27/)).toBeInTheDocument();
  });

  it("can be restored by a person who may edit", async () => {
    const user = userEvent.setup();
    showPage(await page());

    await user.click(screen.getByRole("button", { name: "Restore: Oak desk" }));

    await waitFor(() => expect(commands.restoreProduct).toHaveBeenCalledOnce());
    expect(commands.restoreProduct.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000001",
    });
  });

  it("has no button for a member", async () => {
    signInAs("reader");

    showPage(await page());

    expectOnlyData();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
