import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./quotes-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);
vi.mock("next/navigation", async () => {
  const { address } = await import("./quotes-ui-fixture");
  return { useSearchParams: () => address.params };
});
vi.mock(
  "../../services/commands/archive-quote-command",
  async () => (await import("./quotes-ui-fixture")).commandFiles.archiveQuote,
);
vi.mock(
  "../../services/commands/restore-quote-command",
  async () => (await import("./quotes-ui-fixture")).commandFiles.restoreQuote,
);

import type { QuoteListFilters } from "../../contracts/quote-list.schemas";
import {
  FIRST,
  NORTHWIND,
  openTable,
  resetTable,
} from "./quotes-table-fixture";
import {
  button,
  chooseIn,
  MARTA_ID,
  navigate,
  NORTHWIND_ID,
  prepareBrowser,
} from "./quotes-ui-fixture";

const EMPTY_TEXTS = [
  "No quotes yet. Make the first one.",
  "No quotes yet.",
  "No quote matches the filters.",
  "The archive is empty.",
];

beforeAll(prepareBrowser);

beforeEach(resetTable);

describe("the filters of the list of quotes", () => {
  it.each([
    [
      "status",
      "Every status",
      "Waiting",
      "Waiting for approval",
      "/quotes?search=north&status=pending_approval",
    ],
    [
      "salesperson",
      "Every salesperson",
      "Marta",
      "Marta Nowak",
      "/quotes?search=north&ownerId=0190a000-0000-7000-8000-0000000000c2",
    ],
    [
      "company",
      "Every company",
      "cont",
      "Contoso",
      "/quotes?search=north&companyId=0190a000-0000-7000-8000-000000000302",
    ],
  ])(
    "put the chosen %s in the address, on the first page, next to the others",
    async (_, placeholder, typed, option, href) => {
      const user = openTable([FIRST], {
        query: "search=north&page=3",
        filters: { search: "north" },
      });

      await chooseIn(
        user,
        screen.getByPlaceholderText(placeholder),
        typed,
        option,
      );

      expect(navigate.mock.calls).toEqual([[href]]);
    },
  );

  it.each<[string, string, string, string, Partial<QuoteListFilters>]>([
    ["status", "Every status", "Sent", "status=sent", { status: "sent" }],
    [
      "salesperson",
      "Every salesperson",
      "Marta Nowak",
      `ownerId=${MARTA_ID}`,
      { ownerId: MARTA_ID },
    ],
    [
      "company",
      "Every company",
      "Northwind Traders",
      `companyId=${NORTHWIND_ID}`,
      { companyId: NORTHWIND_ID },
    ],
  ])(
    "show the chosen %s and take it out of the address",
    async (_, placeholder, shown, query, filters) => {
      const user = openTable([FIRST], {
        query: `${query}&page=2`,
        filters,
        company: filters.companyId === undefined ? null : NORTHWIND,
      });
      expect(screen.getByPlaceholderText(placeholder)).toHaveValue(shown);

      await user.click(button("Clear"));

      expect(navigate.mock.calls).toEqual([["/quotes"]]);
    },
  );

  it("show only quotes that end soon, and all of them again", async () => {
    const user = openTable([FIRST], { query: "status=sent&page=2" });
    const soon = screen.getByRole("switch", { name: "Ends within 7 days" });
    expect(soon).not.toBeChecked();

    await user.click(soon);

    expect(navigate.mock.calls).toEqual([
      ["/quotes?status=sent&endsSoon=true"],
    ]);
  });

  it("take “ends soon” out of the address", async () => {
    const user = openTable([FIRST], {
      query: "endsSoon=true&page=2",
      filters: { endsSoon: true },
    });
    const soon = screen.getByRole("switch", { name: "Ends within 7 days" });
    expect(soon).toBeChecked();

    await user.click(soon);

    expect(navigate.mock.calls).toEqual([["/quotes"]]);
  });

  it("search by number or customer and open the archive", async () => {
    const user = openTable([FIRST]);

    await user.type(
      screen.getByRole("searchbox", { name: "Search by number or customer" }),
      "Q/1{Enter}",
    );
    expect(navigate.mock.calls).toEqual([["/quotes?search=Q%2F1"]]);
    navigate.mockClear();

    await user.click(button("Archived"));

    expect(navigate).toHaveBeenCalledOnce();
    expect(navigate.mock.calls[0]?.[0]).toContain("archived=true");
  });

  it("have every control with a name", () => {
    openTable([FIRST]);

    for (const control of [
      ...screen.getAllByRole("combobox"),
      screen.getByRole("switch"),
      screen.getByRole("searchbox"),
    ]) {
      expect(control).toHaveAccessibleName();
    }
  });
});

describe("an empty list of quotes", () => {
  it.each<[string, string, boolean, Partial<QuoteListFilters>]>([
    [
      "asks a person who may edit for the first one",
      "No quotes yet. Make the first one.",
      true,
      {},
    ],
    ["asks a person who may not edit for nothing", "No quotes yet.", false, {}],
    [
      "says that the search found nothing",
      "No quote matches the filters.",
      true,
      { search: "zzz" },
    ],
    [
      "says that the status has nothing",
      "No quote matches the filters.",
      true,
      { status: "sent" },
    ],
    [
      "says that the salesperson has nothing",
      "No quote matches the filters.",
      true,
      { ownerId: MARTA_ID },
    ],
    [
      "says that the company has nothing",
      "No quote matches the filters.",
      true,
      { companyId: NORTHWIND_ID },
    ],
    [
      "says that nothing ends soon",
      "No quote matches the filters.",
      true,
      { endsSoon: true },
    ],
    [
      "says that the archive is empty",
      "The archive is empty.",
      true,
      { archived: true },
    ],
    [
      "says that the search in the archive found nothing",
      "No quote matches the filters.",
      true,
      { archived: true, search: "zzz" },
    ],
  ])("%s", (_, text, canEdit, filters) => {
    openTable([], { canEdit, filters });

    expect(
      EMPTY_TEXTS.filter((known) => screen.queryByText(known) !== null),
    ).toEqual([text]);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByPlaceholderText("Every status")).toBeInTheDocument();
  });

  it("is in Polish for a Polish address", () => {
    openTable([], { locale: "pl" });

    expect(
      screen.getByText("Nie ma jeszcze ofert. Przygotuj pierwszą."),
    ).toBeInTheDocument();
  });

  it("has none of these texts when there is a quote, and its pages can be turned", async () => {
    const user = openTable([FIRST], { totalItems: 51, query: "status=draft" });

    expect(
      EMPTY_TEXTS.filter((known) => screen.queryByText(known) !== null),
    ).toEqual([]);
    await user.click(button("Next"));
    expect(navigate.mock.calls).toEqual([["/quotes?status=draft&page=2"]]);
  });
});
