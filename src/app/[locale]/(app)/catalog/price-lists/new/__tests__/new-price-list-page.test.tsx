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
  "@/features/catalog/services/queries/get-settings-query",
  async () =>
    (await import("../../../__tests__/catalog-pages-fixture")).queryFiles
      .settings,
);
vi.mock(
  "@/features/catalog/services/queries/list-customer-groups-query",
  async () =>
    (await import("../../../__tests__/catalog-pages-fixture")).queryFiles
      .groups,
);
vi.mock(
  "@/features/catalog/services/commands/save-price-list-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/price-ui-fixture"))
      .priceCommandFiles.savePriceList,
);

import {
  prepareBrowser,
  type Locale,
} from "@/features/catalog/components/__tests__/catalog-ui-fixture";
import {
  GROUPS,
  resetPriceUi,
} from "@/features/catalog/components/__tests__/price-ui-fixture";
import {
  NOT_FOUND,
  queries,
  readQueries,
  resetQueries,
  showPage,
  signInAs,
  signOut,
} from "../../../__tests__/catalog-pages-fixture";
import NewPriceListPage from "../page";

const page = (locale: Locale = "en") =>
  NewPriceListPage({ params: Promise.resolve({ locale }) });

beforeAll(prepareBrowser);

beforeEach(() => {
  resetPriceUi();
  resetQueries();
  signInAs("owner");
  queries.groups.mockResolvedValue(GROUPS);
});

describe("/catalog/price-lists/new", () => {
  it.each([
    ["en", "New price list", "Price lists"],
    ["pl", "Nowy cennik", "Cenniki"],
  ] as const)(
    "has a heading and a way back in %s",
    async (locale, title, back) => {
      showPage(await page(locale), locale);

      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: back })).toHaveAttribute(
        "href",
        "/catalog/price-lists",
      );
    },
  );

  it.each(["owner", "pricer"] as const)(
    "is an empty form with the currency of the settings and the groups for the %s",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(screen.getByRole("textbox", { name: /^Name/ })).toHaveValue("");
      expect(screen.getByRole("combobox", { name: /^Currency/ })).toHaveValue(
        "PLN · Polish Zloty",
      );
      expect(screen.getByRole("checkbox", { name: "Partners" })).toBeVisible();
      expect(screen.getByRole("checkbox", { name: "Wholesale" })).toBeVisible();
    },
  );

  it.each(["reader", "editor"] as const)(
    "does not exist for the %s, who may not edit prices",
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
