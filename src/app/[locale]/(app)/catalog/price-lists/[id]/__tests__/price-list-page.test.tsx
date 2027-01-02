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
    (await import("../../../__tests__/catalog-pages-fixture")).queryFiles
      .priceList,
);
vi.mock(
  "@/features/catalog/services/queries/list-prices-query",
  async () =>
    (await import("../../../__tests__/catalog-pages-fixture")).queryFiles
      .prices,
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
vi.mock(
  "@/features/catalog/services/commands/set-prices-command",
  async () =>
    (await import("@/features/catalog/components/__tests__/price-ui-fixture"))
      .priceCommandFiles.setPrices,
);

import { prepareBrowser } from "@/features/catalog/components/__tests__/catalog-ui-fixture";
import {
  PAINT,
  pageOf,
  priceCommands,
  resetPriceUi,
  SPRING_ID,
  STANDARD,
  STANDARD_ID,
} from "@/features/catalog/components/__tests__/price-ui-fixture";
import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import {
  NOT_FOUND,
  queries,
  readQueries,
  resetQueries,
  showPage,
  signInAs,
  signOut,
} from "../../../__tests__/catalog-pages-fixture";
import PriceListPage from "../page";

const NOBODY =
  "This list gives no price to anybody. Choose everyone or a group.";

const page = (search: Record<string, string> = {}) =>
  PriceListPage({
    params: Promise.resolve({ locale: "en", id: STANDARD_ID }),
    searchParams: Promise.resolve(search),
  });

function expectPricesAreTexts(): void {
  expect(screen.getByRole("list", { name: "Prices" })).toHaveTextContent(
    "PLN 1.05",
  );
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetPriceUi();
  resetQueries();
  signInAs("owner");
  queries.priceList.mockResolvedValue(STANDARD);
  queries.prices.mockResolvedValue(pageOf([PAINT]));
});

describe("/catalog/price-lists/<id>", () => {
  it("has the name as its heading, a way back and a summary without warnings", async () => {
    showPage(await page());

    expect(
      screen.getByRole("heading", { level: 1, name: "Standard" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Price lists" })).toHaveAttribute(
      "href",
      "/catalog/price-lists",
    );
    expect(screen.getByText("Everyone")).toBeVisible();
    expect(screen.getByText("Always")).toBeVisible();
    expect(screen.queryByText(NOBODY)).toBeNull();
    expect(screen.queryByText(/^Archived on/)).toBeNull();
    expect(queries.priceList.mock.calls).toEqual([
      ["0190a000-0000-7000-8000-000000000101"],
    ]);
  });

  it("warns about a list for nobody, and about a list with the same first day", async () => {
    queries.priceList.mockResolvedValue({
      ...STANDARD,
      forEveryone: false,
      sameStart: [{ id: SPRING_ID, name: "Spring" }],
    });

    showPage(await page());

    expect(screen.getByText(NOBODY)).toBeVisible();
    expect(screen.getByRole("link", { name: "Spring" })).toHaveAttribute(
      "href",
      "/catalog/price-lists/0190a000-0000-7000-8000-000000000102",
    );
  });

  it("shows the prices that the address asks for", async () => {
    showPage(await page({ search: "paint", missing: "true", page: "2" }));

    expect(queries.prices.mock.calls).toEqual([
      [
        "0190a000-0000-7000-8000-000000000101",
        { search: "paint", missing: "true", page: "2" },
      ],
    ]);
    expect(
      screen.getByRole("searchbox", { name: "Search by code or name" }),
    ).toHaveValue("paint");
    expect(
      screen.getByRole("button", { name: "Without a price" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it.each(["owner", "pricer"] as const)(
    "lets the %s, who may edit prices, change the list and its prices",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(screen.getByRole("link", { name: "Change" })).toHaveAttribute(
        "href",
        "/catalog/price-lists/0190a000-0000-7000-8000-000000000101/edit",
      );
      expect(
        screen.getByRole("button", { name: "Archive: Standard" }),
      ).toBeVisible();
      expect(screen.getByRole("textbox", { name: "Net price" })).toHaveValue(
        "1.05",
      );
      expect(screen.queryByRole("button", { name: /^Restore/ })).toBeNull();
    },
  );

  it.each(["reader", "editor"] as const)(
    "has only texts for the %s, who may not edit prices",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expectPricesAreTexts();
      expect(screen.queryByRole("link", { name: "Change" })).toBeNull();
      expect(screen.queryByRole("button", { name: /^Archive/ })).toBeNull();
    },
  );

  it("archives this list after a question about the effect", async () => {
    const user = userEvent.setup();
    showPage(await page());

    await user.click(screen.getByRole("button", { name: "Archive: Standard" }));
    expect(await findQuestion("Archive this record?")).toHaveTextContent(
      "This list will stop giving prices. You can restore it later.",
    );
    await answerQuestion("Archive this record?", "Archive");

    await waitFor(() =>
      expect(priceCommands.archivePriceList).toHaveBeenCalledOnce(),
    );
    expect(priceCommands.archivePriceList.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000101",
    });
  });

  it("does not exist for an unknown list, and its prices are not read", async () => {
    queries.priceList.mockResolvedValue(null);

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
    expect(readQueries()).toEqual(["priceList"]);
  });

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(readQueries()).toEqual([]);
  });
});

describe("/catalog/price-lists/<id> of an archived list", () => {
  beforeEach(() => {
    queries.priceList.mockResolvedValue({
      ...STANDARD,
      archivedAt: new Date("2027-03-01T03:30:00.000Z"),
    });
  });

  it("has a notice with the day in the time zone of the organization, and only texts", async () => {
    showPage(await page());

    expect(screen.getByText(/^Archived on 2\/28\/27/)).toBeVisible();
    expectPricesAreTexts();
    expect(screen.queryByRole("link", { name: "Change" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Archive/ })).toBeNull();
  });

  it("can be restored by a person who may edit prices", async () => {
    const user = userEvent.setup();
    showPage(await page());

    await user.click(screen.getByRole("button", { name: "Restore: Standard" }));

    await waitFor(() =>
      expect(priceCommands.restorePriceList).toHaveBeenCalledOnce(),
    );
    expect(priceCommands.restorePriceList.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000101",
    });
  });

  it.each(["reader", "editor"] as const)(
    "cannot be restored by the %s",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(screen.getByText(/^Archived on/)).toBeVisible();
      expect(screen.queryByRole("button", { name: /^Restore/ })).toBeNull();
    },
  );
});
