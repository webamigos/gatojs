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
vi.mock("../../services/commands/archive-person-command", async () => ({
  archivePersonCommand: (await import("./contacts-ui-fixture")).commands
    .archivePerson,
}));
vi.mock("../../services/commands/restore-person-command", async () => ({
  restorePersonCommand: (await import("./contacts-ui-fixture")).commands
    .restorePerson,
}));

import { answerQuestion } from "@/test/confirm-dialog";
import type { PersonListFilters } from "../../contracts/person-list.schemas";
import type { PersonRow } from "../../contracts/person.types";
import { PeopleTable } from "../people-table";
import {
  ANNA_ID,
  button,
  commands,
  COMPANY_ID,
  inContactsApp,
  navigate,
  OTHER_COMPANY_ID,
  PIOTR_ID,
  prepareBrowser,
  resetContactsUi,
} from "./contacts-ui-fixture";

const ANNA: PersonRow = {
  id: ANNA_ID,
  name: "Anna Zielińska",
  email: "anna@mail.test",
  phone: "+48 600 300 400",
  companies: [
    { id: COMPANY_ID, name: "Northwind Traders" },
    { id: OTHER_COMPANY_ID, name: "Contoso" },
  ],
};

const PIOTR: PersonRow = {
  id: PIOTR_ID,
  name: "Piotr",
  email: null,
  phone: null,
  companies: [],
};

const ERASED: PersonRow = { ...PIOTR, name: null };

const EMPTY_TEXTS = [
  "No people yet. Add the first one.",
  "No people yet.",
  "No person matches the search.",
  "The archive is empty.",
];

interface TableOptions {
  filters?: Partial<PersonListFilters>;
  canEdit?: boolean;
  canArchive?: boolean;
  query?: string;
}

function openTable(
  rows: PersonRow[],
  { filters, canEdit = true, canArchive = true, query = "" }: TableOptions = {},
) {
  current.params = new URLSearchParams(query);
  render(
    inContactsApp(
      <PeopleTable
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
          ...filters,
        }}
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

describe("the list of people", () => {
  it("has the columns of a person", () => {
    openTable([ANNA]);

    expect(
      screen.getAllByRole("columnheader").map((cell) => cell.textContent),
    ).toEqual(["Name", "Email", "Phone", "Companies", "Actions"]);
  });

  it("has a row for each person, with links to the person and the companies", () => {
    openTable([ANNA, PIOTR]);

    const anna = row(/Anna/);
    expect(
      anna
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      [
        "Anna Zielińska",
        "/contacts/people/0190a000-0000-7000-8000-0000000000e1",
      ],
      [
        "Northwind Traders",
        "/contacts/companies/0190a000-0000-7000-8000-000000000001",
      ],
      ["Contoso", "/contacts/companies/0190a000-0000-7000-8000-000000000002"],
    ]);
    for (const value of ["anna@mail.test", "+48 600 300 400"]) {
      expect(anna.getByRole("cell", { name: value })).toBeInTheDocument();
    }
  });

  it("has a dash for the email, the phone and the companies that are missing", () => {
    openTable([ANNA, PIOTR]);

    expect(row(/Piotr/).getAllByRole("cell", { name: "–" })).toHaveLength(3);
    expect(row(/Anna/).queryByRole("cell", { name: "–" })).toBeNull();
  });

  it("shows names that look like HTML as text", () => {
    openTable([
      {
        ...ANNA,
        name: "<b>Anna</b>",
        companies: [{ id: COMPANY_ID, name: "<i>Firm</i>" }],
      },
    ]);

    expect(screen.getByRole("link", { name: "<b>Anna</b>" })).toBeVisible();
    expect(screen.getByRole("link", { name: "<i>Firm</i>" })).toBeVisible();
  });

  it("is searched by name or email, from the first page", async () => {
    const user = openTable([ANNA], { query: "page=3" });

    await user.type(
      screen.getByRole("searchbox", { name: "Search by name or email" }),
      "anna{Enter}",
    );

    expect(navigate.mock.calls).toEqual([["/contacts/people?search=anna"]]);
  });

  it("opens the archive and keeps the search", async () => {
    const user = openTable([ANNA], {
      query: "search=anna&page=2",
      filters: { search: "anna" },
    });

    await user.click(button("Archived"));

    expect(navigate.mock.calls).toEqual([
      ["/contacts/people?search=anna&archived=true"],
    ]);
  });
});

describe("the order of the list of people", () => {
  it("can be changed by name only", () => {
    openTable([ANNA]);

    expect(header("Name").getByRole("button")).toBeInTheDocument();
    for (const name of ["Email", "Phone", "Companies", "Actions"]) {
      expect(header(name).queryByRole("button")).toBeNull();
    }
  });

  it("is turned round by a press on the name, which it starts with", async () => {
    const user = openTable([ANNA]);
    expect(screen.getByRole("columnheader", { name: "Name" })).toHaveAttribute(
      "aria-sort",
      "ascending",
    );

    await user.click(header("Name").getByRole("button"));

    expect(navigate.mock.calls).toEqual([
      ["/contacts/people?sortBy=name&sortDir=desc"],
    ]);
  });
});

describe("archiving from the list of people", () => {
  it("archives the person of the row after a question", async () => {
    const user = openTable([ANNA, PIOTR]);

    await user.click(button("Archive: Piotr"));
    expect(commands.archivePerson).not.toHaveBeenCalled();
    await answerQuestion("Archive this record?", "Archive");

    await waitFor(() =>
      expect(commands.archivePerson).toHaveBeenCalledTimes(1),
    );
    expect(commands.archivePerson.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-0000000000e2",
    });
    expect(screen.queryByRole("button", { name: /^Restore/ })).toBeNull();
  });

  it("restores the person of the row in the archive", async () => {
    const user = openTable([ANNA, PIOTR], { filters: { archived: true } });

    await user.click(button("Restore: Piotr"));

    await waitFor(() =>
      expect(commands.restorePerson).toHaveBeenCalledTimes(1),
    );
    expect(commands.restorePerson.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-0000000000e2",
    });
    expect(screen.queryByRole("button", { name: /^Archive:/ })).toBeNull();
  });

  it("has a removed person without a name and without a way back", () => {
    openTable([ERASED], { filters: { archived: true } });

    expect(
      screen.getByRole("link", { name: "Removed person" }),
    ).toHaveAttribute(
      "href",
      "/contacts/people/0190a000-0000-7000-8000-0000000000e2",
    );
    expect(row(/Removed person/).queryByRole("button")).toBeNull();
  });

  it.each([false, true])(
    "is not offered without the permission, with archived=%s",
    (archived) => {
      openTable([ANNA], { canArchive: false, filters: { archived } });

      expect(row(/Anna/).queryByRole("button")).toBeNull();
      expect(
        screen.queryByRole("columnheader", { name: "Actions" }),
      ).toBeNull();
    },
  );
});

describe("an empty list of people", () => {
  it.each([
    [
      "asks a person who may edit for the first one",
      "No people yet. Add the first one.",
      { canEdit: true },
    ],
    [
      "asks a person who may not edit for nothing",
      "No people yet.",
      { canEdit: false },
    ],
    [
      "says that the search found nothing",
      "No person matches the search.",
      { filters: { search: "zzz" } },
    ],
    [
      "says that the archive is empty",
      "The archive is empty.",
      { filters: { archived: true } },
    ],
    [
      "says that the search in the archive found nothing",
      "No person matches the search.",
      { filters: { archived: true, search: "zzz" } },
    ],
  ])("%s", (_, text, options: TableOptions) => {
    openTable([], options);

    expect(
      EMPTY_TEXTS.filter((known) => screen.queryByText(known) !== null),
    ).toEqual([text]);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("searchbox")).toBeInTheDocument();
  });
});
