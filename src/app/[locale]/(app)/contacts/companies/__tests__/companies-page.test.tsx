import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("./companies-pages-fixture")).pageIntl,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("sonner", async () => ({
  toast: (
    await import("@/features/contacts/components/__tests__/contacts-ui-fixture")
  ).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () =>
    (
      await import("@/features/contacts/components/__tests__/contacts-ui-fixture")
    ).routing,
);
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", async () => ({
  ...(await import("./companies-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("./companies-pages-fixture")).registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("./companies-pages-fixture")).session,
}));
vi.mock("@/features/contacts/services/queries/list-owners-query", async () => ({
  listOwnersQuery: (await import("./companies-pages-fixture")).queries.owners,
}));
vi.mock(
  "@/features/contacts/services/queries/list-group-options-query",
  async () => ({
    listGroupOptionsQuery: (await import("./companies-pages-fixture")).queries
      .groupOptions,
  }),
);
vi.mock(
  "@/features/contacts/services/queries/list-companies-query",
  async () => ({
    listCompaniesQuery: (await import("./companies-pages-fixture")).queries
      .list,
  }),
);
vi.mock(
  "@/features/contacts/services/commands/archive-company-command",
  async () => ({
    archiveCompanyCommand: (
      await import("@/features/contacts/components/__tests__/contacts-ui-fixture")
    ).commands.archive,
  }),
);
vi.mock(
  "@/features/contacts/services/commands/restore-company-command",
  async () => ({
    restoreCompanyCommand: (
      await import("@/features/contacts/components/__tests__/contacts-ui-fixture")
    ).commands.restore,
  }),
);

import {
  GROUPS,
  MARTA_ID,
  OWNERS,
  PARTNERS_ID,
  prepareBrowser,
  resetContactsUi,
  type Locale,
} from "@/features/contacts/components/__tests__/contacts-ui-fixture";
import CompaniesPage from "../page";
import {
  NOT_FOUND,
  queries,
  session,
  showPage,
  signInAs,
  signOut,
} from "./companies-pages-fixture";

type Search = Record<string, string | string[] | undefined>;

const page = (search: Search = {}, locale: Locale = "en") =>
  CompaniesPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(search),
  });

async function openPage(search: Search = {}, locale: Locale = "en") {
  return showPage(await page(search, locale), locale);
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  signInAs("owner");
  queries.owners.mockReset().mockResolvedValue(OWNERS);
  queries.groupOptions.mockReset().mockResolvedValue(GROUPS);
  queries.list.mockReset().mockResolvedValue({
    items: [
      {
        id: "0190a000-0000-7000-8000-000000000001",
        name: "Northwind Traders",
        identifierValue: "ABC/1",
        city: "Gdańsk",
        groupName: "Partners",
        ownerName: "Marta Nowak",
      },
    ],
    totalItems: 1,
    totalPages: 1,
    currentPage: 1,
    pageSize: 50,
  });
});

describe("/contacts/companies", () => {
  it("has a heading and the companies that the query gives", async () => {
    await openPage();

    expect(
      screen.getByRole("heading", { level: 1, name: "Companies" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Northwind Traders" }),
    ).toHaveAttribute(
      "href",
      "/contacts/companies/0190a000-0000-7000-8000-000000000001",
    );
  });

  it("is in the language of the address", async () => {
    await openPage({}, "pl");

    expect(
      screen.getByRole("heading", { level: 1, name: "Firmy" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Dodaj firmę" })).toHaveAttribute(
      "href",
      "/contacts/companies/new",
    );
  });

  it("shows the filters of the address and hands them to the query", async () => {
    await openPage({
      search: "north",
      ownerId: MARTA_ID,
      groupId: PARTNERS_ID,
      archived: "true",
    });

    expect(screen.getByRole("searchbox")).toHaveValue("north");
    expect(screen.getByRole("combobox", { name: "Owner" })).toHaveValue(
      "Marta Nowak",
    );
    expect(screen.getByRole("combobox", { name: "Group" })).toHaveValue(
      "Partners",
    );
    expect(screen.getByRole("button", { name: "Archived" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(queries.list.mock.calls).toEqual([
      [
        {
          search: "north",
          ownerId: "0190a000-0000-7000-8000-0000000000b1",
          groupId: "0190a000-0000-7000-8000-0000000000d1",
          archived: "true",
        },
      ],
    ]);
  });

  it.each(["owner", "reader"] as const)(
    "leads the %s to the groups of companies",
    async (person) => {
      signInAs(person);

      await openPage();

      expect(
        screen.getByRole("link", { name: "Groups of companies" }),
      ).toHaveAttribute("href", "/contacts/groups");
    },
  );

  it.each(["owner", "assistant"] as const)(
    "offers a new company to the %s, who may edit",
    async (person) => {
      signInAs(person);

      await openPage();

      expect(
        screen.getByRole("link", { name: "Add a company" }),
      ).toHaveAttribute("href", "/contacts/companies/new");
    },
  );

  it.each(["reader", "archivist"] as const)(
    "offers no new company to the %s, who may only look",
    async (person) => {
      signInAs(person);
      queries.list.mockResolvedValue({
        items: [],
        totalItems: 0,
        totalPages: 0,
        currentPage: 1,
        pageSize: 50,
      });

      await openPage();

      expect(screen.getByText("No companies yet.")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Add a company" })).toBeNull();
    },
  );

  it.each([
    ["owner", 1],
    ["archivist", 1],
    ["assistant", 0],
    ["reader", 0],
  ] as const)(
    "gives the %s this many buttons to archive a company: %i",
    async (person, count) => {
      signInAs(person);

      await openPage();

      expect(
        screen.queryAllByRole("button", { name: "Archive: Northwind Traders" }),
      ).toHaveLength(count);
    },
  );

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(queries.list).not.toHaveBeenCalled();
    expect(queries.owners).not.toHaveBeenCalled();
    expect(queries.groupOptions).not.toHaveBeenCalled();
  });

  it("does not exist for a person without a role in the organization", async () => {
    const context = await session.resolveOrgContext();
    session.resolveOrgContext.mockResolvedValue({
      ...context,
      orgRole: null as never,
    });

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
    expect(queries.list).not.toHaveBeenCalled();
  });
});
