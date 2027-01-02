import { screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { current } = vi.hoisted(() => ({
  current: { params: new URLSearchParams() },
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => current.params,
}));
vi.mock("sonner", async () => ({
  toast: (await import("./catalog-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./catalog-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/archive-price-list-command",
  async () =>
    (await import("./price-ui-fixture")).priceCommandFiles.archivePriceList,
);
vi.mock(
  "../../services/commands/restore-price-list-command",
  async () =>
    (await import("./price-ui-fixture")).priceCommandFiles.restorePriceList,
);

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import type { PriceListFilters } from "../../contracts/price-list.schemas";
import type { PriceListRow } from "../../contracts/price.types";
import { PriceListsTable } from "../price-lists-table";
import {
  button,
  navigate,
  prepareBrowser,
  toast,
  type Locale,
} from "./catalog-ui-fixture";
import {
  DRAFT_ID,
  open,
  pageOf,
  priceCommands,
  resetPriceUi,
  SPRING_ID,
  STANDARD_ROW,
  SUMMER_ID,
} from "./price-ui-fixture";

const SPRING: PriceListRow = {
  ...STANDARD_ROW,
  id: SPRING_ID,
  name: "Spring",
  groupNames: ["Partners", "Wholesale"],
  validFrom: "2027-03-01",
  validTo: "2027-03-31",
  state: "ended",
};

const SUMMER: PriceListRow = {
  ...STANDARD_ROW,
  id: SUMMER_ID,
  name: "Summer",
  currency: "EUR",
  forEveryone: false,
  groupNames: ["Wholesale"],
  validFrom: "2027-06-01",
  state: "future",
};

const DRAFT: PriceListRow = {
  ...STANDARD_ROW,
  id: DRAFT_ID,
  name: "Draft",
  forEveryone: false,
  validTo: "2027-12-31",
};

const ALL = [STANDARD_ROW, SPRING, SUMMER, DRAFT];

const EMPTY_TEXTS = [
  "No price lists yet. Add the first one.",
  "No price lists yet.",
  "No price list matches the search.",
  "The archive is empty.",
];

interface TableOptions {
  filters?: Partial<PriceListFilters>;
  canEdit?: boolean;
  query?: string;
  total?: number;
  locale?: Locale;
}

function openTable(
  rows: PriceListRow[],
  { filters, canEdit = true, query = "", total, locale }: TableOptions = {},
) {
  current.params = new URLSearchParams(query);
  return open(
    <PriceListsTable
      result={pageOf(rows, total)}
      filters={{
        page: 1,
        pageSize: 50,
        search: undefined,
        sortBy: "name",
        sortDir: "asc",
        archived: false,
        ...filters,
      }}
      canEdit={canEdit}
    />,
    { locale },
  );
}

function cells(name: RegExp): (string | null)[] {
  return within(screen.getByRole("row", { name }))
    .getAllByRole("cell")
    .map(({ textContent }) => textContent);
}

beforeAll(prepareBrowser);

beforeEach(resetPriceUi);

describe("the list of price lists", () => {
  it("has the state, the currency, the customers and the days of each list", () => {
    openTable(ALL, { canEdit: false });

    expect(
      screen
        .getAllByRole("columnheader")
        .map(({ textContent }) => textContent?.trim()),
    ).toEqual(["Name", "State", "Currency", "For whom", "Valid"]);
    expect(cells(/^Standard/)).toEqual([
      "Standard",
      "Valid",
      "PLN",
      "Everyone",
      "Always",
    ]);
    expect(cells(/^Spring/)).toEqual([
      "Spring",
      "Ended",
      "PLN",
      "Everyone, Partners, Wholesale",
      "Mar 1, 2027 – Mar 31, 2027",
    ]);
    expect(cells(/^Summer/)).toEqual([
      "Summer",
      "Future",
      "EUR",
      "Wholesale",
      "From Jun 1, 2027",
    ]);
    expect(cells(/^Draft/)).toEqual([
      "Draft",
      "Valid",
      "PLN",
      "Nobody",
      "Until Dec 31, 2027",
    ]);
  });

  it("is in Polish for a Polish address", () => {
    openTable(ALL, { canEdit: false, locale: "pl" });

    expect(cells(/^Standard/)).toEqual([
      "Standard",
      "Obowiązuje",
      "PLN",
      "Wszyscy",
      "Zawsze",
    ]);
    expect(cells(/^Summer/).slice(1, 4)).toEqual([
      "Przyszły",
      "EUR",
      "Wholesale",
    ]);
    expect(cells(/^Draft/)[3]).toBe("Nikt");
    expect(cells(/^Spring/)[1]).toBe("Zakończony");
  });

  it("links each name to the page of its list", () => {
    openTable([STANDARD_ROW, SUMMER]);

    expect(screen.getByRole("link", { name: "Standard" })).toHaveAttribute(
      "href",
      "/catalog/price-lists/0190a000-0000-7000-8000-000000000101",
    );
    expect(screen.getByRole("link", { name: "Summer" })).toHaveAttribute(
      "href",
      "/catalog/price-lists/0190a000-0000-7000-8000-000000000103",
    );
  });

  it("is searched by name, from the first page", async () => {
    const user = openTable([STANDARD_ROW], { query: "page=3" });

    await user.type(
      screen.getByRole("searchbox", { name: "Search by name" }),
      "spring{Enter}",
    );

    expect(navigate.mock.calls).toEqual([
      ["/catalog/price-lists?search=spring"],
    ]);
  });

  it("opens the archive", async () => {
    const user = openTable([STANDARD_ROW]);

    await user.click(button("Archived"));

    expect(navigate.mock.calls).toEqual([
      ["/catalog/price-lists?archived=true"],
    ]);
  });

  it("goes to the next page", async () => {
    const user = openTable(ALL, { total: 51 });

    await user.click(button("Next"));

    expect(navigate.mock.calls).toEqual([["/catalog/price-lists?page=2"]]);
  });

  it("can be sorted by name only", async () => {
    const user = openTable([STANDARD_ROW]);
    for (const name of ["State", "Currency", "For whom", "Valid", "Actions"]) {
      expect(
        within(screen.getByRole("columnheader", { name })).queryByRole(
          "button",
        ),
      ).toBeNull();
    }

    await user.click(
      within(screen.getByRole("columnheader", { name: "Name" })).getByRole(
        "button",
      ),
    );

    expect(navigate.mock.calls).toEqual([
      ["/catalog/price-lists?sortBy=name&sortDir=desc"],
    ]);
  });
});

describe("archiving from the list of price lists", () => {
  it("archives the list of the row after a question about the effect", async () => {
    const user = openTable([STANDARD_ROW, SUMMER]);

    await user.click(button("Archive: Summer"));
    expect(await findQuestion("Archive this record?")).toHaveTextContent(
      "This list will stop giving prices. You can restore it later.",
    );
    expect(priceCommands.archivePriceList).not.toHaveBeenCalled();
    await answerQuestion("Archive this record?", "Archive");

    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    expect(
      priceCommands.archivePriceList.mock.calls.map(([input]) => input),
    ).toEqual([{ recordId: "0190a000-0000-7000-8000-000000000103" }]);
    expect(screen.queryByRole("button", { name: /^Restore/ })).toBeNull();
  });

  it("restores the list of the row in the archive", async () => {
    const user = openTable([STANDARD_ROW, SUMMER], {
      filters: { archived: true },
    });

    await user.click(button("Restore: Summer"));

    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    expect(
      priceCommands.restorePriceList.mock.calls.map(([input]) => input),
    ).toEqual([{ recordId: "0190a000-0000-7000-8000-000000000103" }]);
    expect(screen.queryByRole("button", { name: /^Archive:/ })).toBeNull();
  });

  it.each([false, true])(
    "is not offered without the permission, with archived=%s",
    (archived) => {
      openTable([STANDARD_ROW], { canEdit: false, filters: { archived } });

      expect(screen.getByRole("link", { name: "Standard" })).toBeVisible();
      expect(
        screen.queryByRole("button", { name: /^(Archive|Restore):/ }),
      ).toBeNull();
    },
  );
});

describe("an empty list of price lists", () => {
  it.each([
    [
      "asks a person who may edit for the first one",
      "No price lists yet. Add the first one.",
      { canEdit: true },
    ],
    [
      "asks a person who may not edit for nothing",
      "No price lists yet.",
      { canEdit: false },
    ],
    [
      "says that the search found nothing",
      "No price list matches the search.",
      { filters: { search: "zzz" } },
    ],
    [
      "says that the archive is empty",
      "The archive is empty.",
      { filters: { archived: true } },
    ],
    [
      "says that the search in the archive found nothing",
      "No price list matches the search.",
      { filters: { archived: true, search: "zzz" } },
    ],
  ])("%s", (_, text, options: TableOptions) => {
    openTable([], options);

    expect(
      EMPTY_TEXTS.filter((known) => screen.queryByText(known) !== null),
    ).toEqual([text]);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });
});
