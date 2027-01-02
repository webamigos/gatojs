import { screen } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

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
  "@/features/catalog/services/queries/list-price-lists-query",
  async () =>
    (await import("../../__tests__/catalog-pages-fixture")).queryFiles
      .priceLists,
);
vi.mock(
  "@/features/catalog/services/queries/get-settings-query",
  async () =>
    (await import("../../__tests__/catalog-pages-fixture")).queryFiles.settings,
);
vi.mock(
  "@/features/catalog/services/commands/archive-price-list-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/price-ui-fixture"))
      .priceCommandFiles.archivePriceList,
);
vi.mock(
  "@/features/catalog/services/commands/restore-price-list-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/price-ui-fixture"))
      .priceCommandFiles.restorePriceList,
);

import {
  prepareBrowser,
  type Locale,
} from "@/features/catalog/components/__tests__/catalog-ui-fixture";
import {
  pageOf,
  resetPriceUi,
  STANDARD_ROW,
} from "@/features/catalog/components/__tests__/price-ui-fixture";
import {
  queries,
  readQueries,
  resetQueries,
  showPage,
  signInAs,
  signOut,
} from "../../__tests__/catalog-pages-fixture";
import PriceListsPage from "../page";

type Search = Record<string, string | string[] | undefined>;

const page = (search: Search = {}, locale: Locale = "en") =>
  PriceListsPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(search),
  });

beforeAll(prepareBrowser);

beforeEach(() => {
  resetPriceUi();
  resetQueries();
  signInAs("owner");
  queries.priceLists.mockResolvedValue(pageOf([STANDARD_ROW]));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("/catalog/price-lists", () => {
  it.each([
    ["en", "Price lists", "Add a price list"],
    ["pl", "Cenniki", "Dodaj cennik"],
  ] as const)("has a heading and a link in %s", async (locale, title, add) => {
    showPage(await page({}, locale), locale);

    expect(
      screen.getByRole("heading", { level: 1, name: title }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: add })).toHaveAttribute(
      "href",
      "/catalog/price-lists/new",
    );
  });

  it("shows what the address asks for", async () => {
    showPage(await page({ search: "stand", archived: "true" }));

    expect(queries.priceLists.mock.calls).toEqual([
      [{ search: "stand", archived: "true" }],
    ]);
    expect(
      screen.getByRole("searchbox", { name: "Search by name" }),
    ).toHaveValue("stand");
    expect(
      screen.getByRole("button", { name: "Restore: Standard" }),
    ).toBeInTheDocument();
  });

  it("checks a price today in the time zone of the organization, in the currency of the settings", async () => {
    vi.setSystemTime(new Date("2027-04-01T03:30:00.000Z"));

    showPage(await page());

    expect(screen.getByRole("textbox", { name: /^Day/ })).toHaveValue(
      "03/31/2027",
    );
    expect(screen.getByRole("combobox", { name: /^Currency/ })).toHaveValue(
      "PLN · Polish Zloty",
    );
    expect(screen.getByRole("textbox", { name: /^Quantity/ })).toHaveValue("1");
  });

  it.each(["owner", "pricer"] as const)(
    "lets the %s, who may edit prices, add and archive",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(
        screen.getByRole("link", { name: "Add a price list" }),
      ).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Archive: Standard" }),
      ).toBeVisible();
    },
  );

  it.each(["reader", "editor"] as const)(
    "has the list and the check of a price, and nothing to change for the %s",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(screen.getByRole("link", { name: "Standard" })).toBeVisible();
      expect(screen.getByRole("button", { name: "Check" })).toBeVisible();
      expect(
        screen.queryByRole("link", { name: "Add a price list" }),
      ).toBeNull();
      expect(screen.queryByRole("button", { name: /^Archive:/ })).toBeNull();
    },
  );

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(readQueries()).toEqual([]);
  });
});
