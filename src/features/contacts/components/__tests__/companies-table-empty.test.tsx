import { render, screen } from "@testing-library/react";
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

import type { CompanyListFilters } from "../../contracts/company-list.schemas";
import type { CompanyRow } from "../../contracts/company.types";
import { CompaniesTable } from "../companies-table";
import {
  button,
  combobox,
  COMPANY_ID,
  GROUPS,
  inContactsApp,
  MARTA_ID,
  navigate,
  OWNERS,
  PARTNERS_ID,
  prepareBrowser,
  RESELLERS_ID,
  resetContactsUi,
  type Locale,
} from "./contacts-ui-fixture";

const NORTHWIND: CompanyRow = {
  id: COMPANY_ID,
  name: "Northwind Traders",
  identifierValue: "ABC/1",
  city: "Gdańsk",
  groupName: "Partners",
  ownerName: "Marta Nowak",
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
  groups?: typeof GROUPS;
  locale?: Locale;
}

function openTable(
  rows: CompanyRow[],
  {
    filters,
    canEdit = true,
    canArchive = true,
    query = "",
    groups = GROUPS,
    locale,
  }: TableOptions = {},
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
          groupId: undefined,
          ...filters,
        }}
        owners={OWNERS}
        groups={groups}
        canEdit={canEdit}
        canArchive={canArchive}
      />,
      { locale },
    ),
  );
}

beforeAll(prepareBrowser);

beforeEach(resetContactsUi);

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
      "says that the group has nothing",
      "No company matches the search.",
      { filters: { groupId: PARTNERS_ID } },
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

describe("a filter by a group that is not on the list of groups", () => {
  const ONLY_PARTNERS = GROUPS.slice(0, 1);

  it.each([
    ["en", "Group", "Unknown group", ONLY_PARTNERS],
    ["en", "Group", "Unknown group", []],
    ["pl", "Grupa", "Nieznana grupa", ONLY_PARTNERS],
    ["pl", "Grupa", "Nieznana grupa", []],
  ] as const)(
    "in %s is shown in the field %s as %s",
    (locale, label, name, groups) => {
      openTable([], {
        locale,
        groups: [...groups],
        filters: { groupId: RESELLERS_ID },
      });

      expect(combobox(label)).toHaveValue(name);
    },
  );

  it.each([[ONLY_PARTNERS], [[]]])("can be cleared", async (groups) => {
    openTable([], {
      groups,
      query: `search=north&groupId=${RESELLERS_ID}&page=2`,
      filters: { search: "north", groupId: RESELLERS_ID },
    });

    await userEvent.setup().click(button("Clear"));

    expect(navigate.mock.calls).toEqual([["/contacts/companies?search=north"]]);
  });

  it("does not add an unknown group to the choice when the group is known", async () => {
    openTable([], { filters: { groupId: PARTNERS_ID } });

    await userEvent.setup().click(combobox("Group"));

    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Partners",
      "Resellers",
    ]);
  });
});
