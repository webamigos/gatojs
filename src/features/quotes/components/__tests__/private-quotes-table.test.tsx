import { screen, within } from "@testing-library/react";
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

import type { QuoteRow } from "../../contracts/quote.types";
import { FIRST, openTable, resetTable, SECOND } from "./quotes-table-fixture";
import {
  button,
  chooseIn,
  navigate,
  prepareBrowser,
} from "./quotes-ui-fixture";

const ANYBODY = "Companies and private persons";

function row(name: RegExp) {
  return within(screen.getByRole("row", { name }));
}

beforeAll(prepareBrowser);

beforeEach(resetTable);

describe("the customer in the list of quotes", () => {
  it.each<[string, QuoteRow["customer"], string]>([
    ["a company", { kind: "company", name: "Northwind" }, "Northwind"],
    ["a private person", { kind: "person", name: "Anna Nowak" }, "Anna Nowak"],
    [
      "a person whose data was removed",
      { kind: "person", name: null },
      "Personal data removed",
    ],
    ["nobody", null, "No customer"],
  ])("is shown for %s", (_, customer, text) => {
    openTable([{ ...FIRST, customer }, SECOND]);

    expect(
      screen.getByRole("columnheader", { name: "Customer" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Company" })).toBeNull();
    expect(
      row(/Q\/1\/2027/).getByRole("cell", { name: text }),
    ).toBeInTheDocument();
    expect(
      row(/Q\/2\/2027/).getByRole("cell", { name: "Contoso" }),
    ).toBeInTheDocument();
  });

  it("is named in Polish, also in the filter and the search", async () => {
    const user = openTable(
      [
        { ...FIRST, customer: null },
        { ...SECOND, customer: { kind: "person", name: null } },
      ],
      { locale: "pl" },
    );

    expect(
      screen.getByRole("columnheader", { name: "Klient" }),
    ).toBeInTheDocument();
    expect(
      row(/Q\/1\/2027/).getByRole("cell", { name: "Brak klienta" }),
    ).toBeInTheDocument();
    expect(
      row(/Q\/2\/2027/).getByRole("cell", { name: "Dane osobowe usunięte" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("searchbox", { name: "Szukaj po numerze lub kliencie" }),
    ).toBeInTheDocument();
    const filter = screen.getByRole("combobox", { name: "Klient" });
    expect(filter).toHaveAttribute("placeholder", "Firmy i osoby prywatne");
    await chooseIn(user, filter, "Osoba", "Osoba prywatna");
    expect(navigate.mock.calls).toEqual([["/quotes?buyer=person"]]);
  });
});

describe("the filter of companies and private persons", () => {
  it("is empty at the start and has two choices", async () => {
    const user = openTable([FIRST]);
    const filter = screen.getByRole("combobox", { name: "Customer" });
    expect(filter).toHaveValue("");
    expect(filter).toHaveAttribute("placeholder", ANYBODY);

    await user.click(filter);

    expect(
      (await screen.findAllByRole("option")).map(
        ({ textContent }) => textContent,
      ),
    ).toEqual(["Company", "Private person"]);
  });

  it.each([
    ["Company", "/quotes?search=north&buyer=company"],
    ["Private person", "/quotes?search=north&buyer=person"],
  ])(
    "puts “%s” in the address, on the first page, next to the others",
    async (option, href) => {
      const user = openTable([FIRST], {
        query: "search=north&page=3",
        filters: { search: "north" },
      });

      await chooseIn(user, screen.getByPlaceholderText(ANYBODY), option);

      expect(navigate.mock.calls).toEqual([[href]]);
    },
  );

  it.each([
    ["company", "Company"],
    ["person", "Private person"],
  ] as const)(
    "shows the chosen %s and takes it out of the address",
    async (buyer, shown) => {
      const user = openTable([FIRST], {
        query: `buyer=${buyer}&page=2`,
        filters: { buyer },
      });
      expect(screen.getByPlaceholderText(ANYBODY)).toHaveValue(shown);

      await user.click(button("Clear"));

      expect(navigate.mock.calls).toEqual([["/quotes"]]);
    },
  );

  it.each([
    ["company", false],
    ["person", false],
    ["person", true],
  ] as const)(
    "says that nothing was found for %s with archived=%s",
    (buyer, archived) => {
      openTable([], { filters: { buyer, archived } });

      expect(
        screen.getByText("No quote matches the filters."),
      ).toBeInTheDocument();
      expect(
        screen.queryByText("No quotes yet. Make the first one."),
      ).toBeNull();
      expect(screen.queryByText("The archive is empty.")).toBeNull();
    },
  );
});
