import { screen } from "@testing-library/react";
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
  "@/features/catalog/services/queries/get-settings-query",
  async () =>
    (await import("../../../__tests__/catalog-pages-fixture")).queryFiles
      .settings,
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

import {
  prepareBrowser,
  resetCatalogUi,
  type Locale,
} from "@/features/catalog/components/__tests__/catalog-ui-fixture";
import {
  NOT_FOUND,
  queries,
  readQueries,
  resetQueries,
  showPage,
  signInAs,
  signOut,
} from "../../../__tests__/catalog-pages-fixture";
import NewProductPage from "../page";

const NEEDED = ["Add a tax rate first.", "Add a unit first."];

const page = (locale: Locale = "en") =>
  NewProductPage({ params: Promise.resolve({ locale }) });

beforeAll(prepareBrowser);

beforeEach(() => {
  resetCatalogUi();
  resetQueries();
  signInAs("owner");
});

describe("/catalog/products/new", () => {
  it("has a heading, a way back and a form with the defaults of the settings", async () => {
    showPage(await page());

    expect(
      screen.getByRole("heading", { level: 1, name: "New product" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Products" })).toHaveAttribute(
      "href",
      "/catalog/products",
    );
    expect(screen.getByRole("textbox", { name: /^Name/ })).toHaveValue("");
    expect(screen.getByRole("combobox", { name: /^Unit/ })).toHaveValue("pcs");
    expect(screen.getByRole("combobox", { name: /^Tax rate/ })).toHaveValue(
      "Reduced",
    );
    expect(NEEDED.filter((text) => screen.queryByText(text))).toEqual([]);
  });

  it("is in the language of the address", async () => {
    showPage(await page("pl"), "pl");

    expect(
      screen.getByRole("heading", { level: 1, name: "Nowy produkt" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: /^Stawka podatku/ }),
    ).toBeInTheDocument();
  });

  it("is a form for a custom role that may edit", async () => {
    signInAs("editor");

    showPage(await page());

    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
  });

  it("asks for a tax rate instead of a form when there is none", async () => {
    queries.rates.mockResolvedValue([]);

    showPage(await page());

    expect(NEEDED.filter((text) => screen.queryByText(text))).toEqual([
      "Add a tax rate first.",
    ]);
    expect(
      screen.getByRole("link", { name: "Open the catalog settings" }),
    ).toHaveAttribute("href", "/catalog/settings");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("asks for a unit instead of a form when there is none", async () => {
    queries.units.mockResolvedValue([]);

    showPage(await page());

    expect(NEEDED.filter((text) => screen.queryByText(text))).toEqual([
      "Add a unit first.",
    ]);
    expect(
      screen.getByRole("link", { name: "Open the catalog settings" }),
    ).toHaveAttribute("href", "/catalog/settings");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("asks for both when there is neither", async () => {
    queries.units.mockResolvedValue([]);
    queries.rates.mockResolvedValue([]);

    showPage(await page());

    expect(NEEDED.filter((text) => screen.queryByText(text))).toEqual([
      "Add a tax rate first.",
      "Add a unit first.",
    ]);
  });

  it.each(["reader", "pricer"] as const)(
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
