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
  "@/features/catalog/services/queries/get-settings-query",
  async () =>
    (await import("../../__tests__/catalog-pages-fixture")).queryFiles.settings,
);
vi.mock(
  "@/features/catalog/services/queries/list-units-query",
  async () =>
    (await import("../../__tests__/catalog-pages-fixture")).queryFiles.units,
);
vi.mock(
  "@/features/catalog/services/queries/list-tax-rates-query",
  async () =>
    (await import("../../__tests__/catalog-pages-fixture")).queryFiles.rates,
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
  "@/features/catalog/services/commands/update-settings-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/catalog-ui-fixture"))
      .commandFiles.updateSettings,
);
vi.mock(
  "@/features/catalog/services/commands/save-unit-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/catalog-ui-fixture"))
      .commandFiles.saveUnit,
);
vi.mock(
  "@/features/catalog/services/commands/delete-unit-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/catalog-ui-fixture"))
      .commandFiles.deleteUnit,
);
vi.mock(
  "@/features/catalog/services/commands/save-tax-rate-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/catalog-ui-fixture"))
      .commandFiles.saveTaxRate,
);
vi.mock(
  "@/features/catalog/services/commands/archive-tax-rate-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/catalog-ui-fixture"))
      .commandFiles.archiveTaxRate,
);

import {
  prepareBrowser,
  resetCatalogUi,
  type Locale,
} from "@/features/catalog/components/__tests__/catalog-ui-fixture";
import {
  readQueries,
  resetQueries,
  showPage,
  signInAs,
  signOut,
  type Person,
} from "../../__tests__/catalog-pages-fixture";
import CatalogSettingsPage from "../page";

const page = (locale: Locale = "en") =>
  CatalogSettingsPage({ params: Promise.resolve({ locale }) });

const SETTINGS_BUTTONS = ["Save"];
const DICTIONARY_BUTTONS = [
  "Add a unit",
  "Change h",
  "Delete h",
  "Change pcs",
  "Add a tax rate",
  "Change Full",
  "Archive: Full",
  "Change Reduced",
  "Archive: Reduced",
];

beforeAll(prepareBrowser);

beforeEach(() => {
  resetCatalogUi();
  resetQueries();
  signInAs("owner");
});

describe("/catalog/settings", () => {
  it("has a heading, a way back and the saved settings", async () => {
    showPage(await page());

    expect(
      screen.getByRole("heading", { level: 1, name: "Catalog settings" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Products" })).toHaveAttribute(
      "href",
      "/catalog/products",
    );
    expect(
      screen.getByRole("combobox", { name: "Unit of a new product" }),
    ).toHaveValue("pcs");
    expect(
      screen.getByRole("combobox", { name: "Tax rate of a new product" }),
    ).toHaveValue("Reduced");
  });

  it("is in the language of the address", async () => {
    showPage(await page("pl"), "pl");

    expect(
      screen.getByRole("heading", { level: 1, name: "Ustawienia katalogu" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Produkty" })).toBeInTheDocument();
  });

  it.each<[Person, string[]]>([
    ["owner", [...SETTINGS_BUTTONS, ...DICTIONARY_BUTTONS]],
    ["pricer", SETTINGS_BUTTONS],
    ["editor", DICTIONARY_BUTTONS],
    ["reader", []],
  ])(
    "gives the %s only the controls of the permissions",
    async (person, names) => {
      signInAs(person);

      showPage(await page());

      expect(screen.getByRole("region", { name: "Units" })).toBeVisible();
      expect(screen.getByRole("region", { name: "Tax rates" })).toBeVisible();
      expect(
        [...SETTINGS_BUTTONS, ...DICTIONARY_BUTTONS].filter(
          (name) => screen.queryByRole("button", { name }) !== null,
        ),
      ).toEqual(names);
      expect(
        screen.queryAllByRole("region", { name: "Currency and defaults" }),
      ).toHaveLength(names.includes("Save") ? 1 : 0);
    },
  );

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(readQueries()).toEqual([]);
  });
});
