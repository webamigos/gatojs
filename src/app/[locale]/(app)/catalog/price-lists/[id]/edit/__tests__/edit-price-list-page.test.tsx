import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("../../../../__tests__/catalog-pages-fixture")).pageIntl,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", async () => ({
  ...(await import("../../../../__tests__/catalog-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("../../../../__tests__/catalog-pages-fixture")).registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("../../../../__tests__/catalog-pages-fixture")).session,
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
  "@/features/catalog/services/queries/get-price-list-query",
  async () =>
    (await import("../../../../__tests__/catalog-pages-fixture")).queryFiles
      .priceList,
);
vi.mock(
  "@/features/catalog/services/queries/list-customer-groups-query",
  async () =>
    (await import("../../../../__tests__/catalog-pages-fixture")).queryFiles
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
  STANDARD,
  STANDARD_ID,
  WHOLESALE_ID,
} from "@/features/catalog/components/__tests__/price-ui-fixture";
import {
  NOT_FOUND,
  queries,
  readQueries,
  resetQueries,
  showPage,
  signInAs,
  signOut,
} from "../../../../__tests__/catalog-pages-fixture";
import EditPriceListPage from "../page";

const page = (locale: Locale = "en") =>
  EditPriceListPage({ params: Promise.resolve({ locale, id: STANDARD_ID }) });

beforeAll(prepareBrowser);

beforeEach(() => {
  resetPriceUi();
  resetQueries();
  signInAs("owner");
  queries.groups.mockResolvedValue(GROUPS);
  queries.priceList.mockResolvedValue({
    ...STANDARD,
    groups: [{ id: WHOLESALE_ID, name: "Wholesale" }],
  });
});

describe("/catalog/price-lists/<id>/edit", () => {
  it.each([
    ["en", "Change the price list", "Price lists"],
    ["pl", "Zmiana cennika", "Cenniki"],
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
    "is a form with the saved values for the %s",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(screen.getByRole("textbox", { name: /^Name/ })).toHaveValue(
        "Standard",
      );
      expect(screen.getByRole("checkbox", { name: "Wholesale" })).toBeChecked();
      expect(
        screen.getByRole("checkbox", { name: "Partners" }),
      ).not.toBeChecked();
      expect(queries.priceList.mock.calls).toEqual([
        ["0190a000-0000-7000-8000-000000000101"],
      ]);
    },
  );

  it("does not exist for an unknown list", async () => {
    queries.priceList.mockResolvedValue(null);

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
  });

  it("does not exist for an archived list", async () => {
    queries.priceList.mockResolvedValue({
      ...STANDARD,
      archivedAt: new Date("2027-03-01T03:30:00.000Z"),
    });

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
  });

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
