import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { current } = vi.hoisted(() => ({
  current: { params: new URLSearchParams() },
}));

vi.mock("sonner", async () => ({
  toast: (await import("./contacts-ui-fixture")).toast,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => current.params,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./contacts-ui-fixture")).routing,
);
vi.mock("../../services/commands/archive-company-command", async () => ({
  archiveCompanyCommand: (await import("./contacts-ui-fixture")).commands
    .archive,
}));
vi.mock("../../services/commands/restore-company-command", async () => ({
  restoreCompanyCommand: (await import("./contacts-ui-fixture")).commands
    .restore,
}));

import { answerQuestion } from "@/test/confirm-dialog";
import type { CompanyListFilters } from "../../contracts/company-list.schemas";
import type { CompanyRow } from "../../contracts/company.types";
import { CompaniesTable } from "../companies-table";
import {
  button,
  combobox,
  commands,
  COMPANY_ID,
  inContactsApp,
  MARTA_ID,
  navigate,
  OTHER_COMPANY_ID,
  OWNERS,
  prepareBrowser,
  resetContactsUi,
} from "./contacts-ui-fixture";

const NORTHWIND: CompanyRow = {
  id: COMPANY_ID,
  name: "Northwind Traders",
  identifierValue: "ABC/1",
  city: "Gdańsk",
  ownerName: "Marta Nowak",
};

const CONTOSO: CompanyRow = {
  id: OTHER_COMPANY_ID,
  name: "Contoso",
  identifierValue: null,
  city: null,
  ownerName: null,
};

const EMPTY_TEXTS = [
  "No companies yet. Add the first one.",
  "No companies yet.",
  "No company matches the search.",
  "The archive is empty.",
];

interface TableOptions {
  filters?: Partial<CompanyListFilters>;
  canEdit?: boolean;
  canArchive?: boolean;
  query?: string;
}

function openTable(
  rows: CompanyRow[],
  { filters, canEdit = true, canArchive = true, query = "" }: TableOptions = {},
) {
  current.params = new URLSearchParams(query);
  render(
    inContactsApp(
      <CompaniesTable
        result={{
          items: rows,
          totalItems: rows.length,
          totalPages: 1,
          currentPage: 1,
          pageSize: 50,
        }}
        filters={{
          page: 1,
          pageSize: 50,
          search: undefined,
          sortBy: "name",
          sortDir: "asc",
          archived: false,
          ownerId: undefined,
          ...filters,
        }}
        owners={OWNERS}
        canEdit={canEdit}
        canArchive={canArchive}
      />,
    ),
  );
  return userEvent.setup();
}

function row(name: RegExp) {
  return within(screen.getByRole("row", { name }));
}

function header(name: string) {
  return within(screen.getByRole("columnheader", { name }));
}

beforeAll(prepareBrowser);

beforeEach(resetContactsUi);

describe("the list of companies", () => {
  it("has a row for each company, with a link to its page", () => {
    openTable([NORTHWIND, CONTOSO]);

    expect(
      screen.getByRole("link", { name: "Northwind Traders" }),
    ).toHaveAttribute(
      "href",
      "/contacts/companies/0190a000-0000-7000-8000-000000000001",
    );
    expect(screen.getByRole("link", { name: "Contoso" })).toHaveAttribute(
      "href",
      "/contacts/companies/0190a000-0000-7000-8000-000000000002",
    );
    for (const value of ["ABC/1", "Gdańsk", "Marta Nowak"]) {
      expect(
        row(/Northwind/).getByRole("cell", { name: value }),
      ).toBeInTheDocument();
    }
  });

  it("has a dash for the number, the city and the owner that are missing", () => {
    openTable([NORTHWIND, CONTOSO]);

    expect(row(/Contoso/).getAllByRole("cell", { name: "–" })).toHaveLength(3);
    expect(row(/Northwind/).queryByRole("cell", { name: "–" })).toBeNull();
  });

  it("shows a name that looks like HTML as text", () => {
    openTable([{ ...NORTHWIND, name: "<b>Bold</b>" }]);

    expect(
      screen.getByRole("link", { name: "<b>Bold</b>" }),
    ).toBeInTheDocument();
  });

  it("is searched by name, number, city or email", async () => {
    const user = openTable([NORTHWIND], { query: "page=3" });

    await user.type(
      screen.getByRole("searchbox", {
        name: "Search by name, number, city or email",
      }),
      "north{Enter}",
    );

    expect(navigate.mock.calls).toEqual([["/contacts/companies?search=north"]]);
  });
});

describe("archiving from the list of companies", () => {
  it("archives the company of the row after a question", async () => {
    const user = openTable([NORTHWIND, CONTOSO]);

    await user.click(button("Archive: Contoso"));
    await answerQuestion("Archive this record?", "Archive");

    await waitFor(() => expect(commands.archive).toHaveBeenCalledTimes(1));
    expect(commands.archive.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000002",
    });
    expect(screen.queryByRole("button", { name: /^Restore/ })).toBeNull();
  });

  it("restores the company of the row in the archive", async () => {
    const user = openTable([NORTHWIND, CONTOSO], {
      filters: { archived: true },
    });

    await user.click(button("Restore: Contoso"));

    await waitFor(() => expect(commands.restore).toHaveBeenCalledTimes(1));
    expect(commands.restore.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000002",
    });
    expect(screen.queryByRole("button", { name: /^Archive:/ })).toBeNull();
  });

  it.each([false, true])(
    "is not offered without the permission, with archived=%s",
    (archived) => {
      openTable([NORTHWIND], { canArchive: false, filters: { archived } });

      expect(
        screen.getByRole("link", { name: "Northwind Traders" }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Archive:/ })).toBeNull();
      expect(screen.queryByRole("button", { name: /^Restore:/ })).toBeNull();
    },
  );
});

describe("the filters of the list of companies", () => {
  it("put the chosen owner in the address, on the first page, next to the other filters", async () => {
    const user = openTable([NORTHWIND], {
      query: "search=north&page=3",
      filters: { search: "north" },
    });
    expect(combobox("Owner")).toHaveAttribute("placeholder", "Everyone");

    await user.click(combobox("Owner"));
    await user.click(
      await screen.findByRole("option", { name: "Marta Nowak" }),
    );

    expect(navigate.mock.calls).toEqual([
      [
        "/contacts/companies?search=north&ownerId=0190a000-0000-7000-8000-0000000000b1",
      ],
    ]);
  });

  it("show the chosen owner and take it out of the address", async () => {
    const user = openTable([NORTHWIND], {
      query: `ownerId=${MARTA_ID}&page=2`,
      filters: { ownerId: MARTA_ID },
    });
    expect(combobox("Owner")).toHaveValue("Marta Nowak");

    await user.click(button("Clear"));

    expect(navigate.mock.calls).toEqual([["/contacts/companies"]]);
  });

  it("open the archive", async () => {
    const user = openTable([NORTHWIND]);

    await user.click(button("Archived"));

    expect(navigate.mock.calls).toEqual([
      ["/contacts/companies?archived=true"],
    ]);
  });
});

describe("the order of the list of companies", () => {
  it("can be changed by name and by city only", () => {
    openTable([NORTHWIND]);

    expect(header("Name").getByRole("button")).toBeInTheDocument();
    expect(header("City").getByRole("button")).toBeInTheDocument();
    expect(header("Tax number").queryByRole("button")).toBeNull();
    expect(header("Owner").queryByRole("button")).toBeNull();
    expect(header("Actions").queryByRole("button")).toBeNull();
  });

  it("is from A to Z after the first press on the city, also when the first company has none", async () => {
    const user = openTable([CONTOSO, NORTHWIND], { query: "page=2" });

    await user.click(header("City").getByRole("button"));

    expect(navigate.mock.calls).toEqual([
      ["/contacts/companies?sortBy=city&sortDir=asc"],
    ]);
  });

  it("is turned round by a press on the name, which it starts with", async () => {
    const user = openTable([NORTHWIND]);
    expect(screen.getByRole("columnheader", { name: "Name" })).toHaveAttribute(
      "aria-sort",
      "ascending",
    );

    await user.click(header("Name").getByRole("button"));

    expect(navigate.mock.calls).toEqual([
      ["/contacts/companies?sortBy=name&sortDir=desc"],
    ]);
  });
});

describe("an empty list of companies", () => {
  it.each([
    [
      "asks a person who may edit for the first one",
      "No companies yet. Add the first one.",
      { canEdit: true },
    ],
    [
      "asks a person who may not edit for nothing",
      "No companies yet.",
      { canEdit: false },
    ],
    [
      "says that the search found nothing",
      "No company matches the search.",
      { filters: { search: "zzz" } },
    ],
    [
      "says that the owner has nothing",
      "No company matches the search.",
      { filters: { ownerId: MARTA_ID } },
    ],
    [
      "says that the archive is empty",
      "The archive is empty.",
      { filters: { archived: true } },
    ],
    [
      "says that the search in the archive found nothing",
      "No company matches the search.",
      { filters: { archived: true, search: "zzz" } },
    ],
    [
      "says that the owner has nothing in the archive",
      "No company matches the search.",
      { filters: { archived: true, ownerId: MARTA_ID } },
    ],
  ])("%s", (_, text, options: TableOptions) => {
    openTable([], options);

    expect(
      EMPTY_TEXTS.filter((known) => screen.queryByText(known) !== null),
    ).toEqual([text]);
    expect(combobox("Owner")).toBeInTheDocument();
  });

  it("has none of these texts when there is a company", () => {
    openTable([NORTHWIND]);

    expect(
      EMPTY_TEXTS.filter((known) => screen.queryByText(known) !== null),
    ).toEqual([]);
  });
});
