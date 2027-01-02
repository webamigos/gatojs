import { screen, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("../../companies/__tests__/companies-pages-fixture"))
    .pageIntl,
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
  ...(await import("../../companies/__tests__/companies-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("../../companies/__tests__/companies-pages-fixture"))
    .registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("../../companies/__tests__/companies-pages-fixture"))
    .session,
}));
vi.mock("@/features/contacts/services/queries/list-people-query", async () => ({
  listPeopleQuery: (
    await import("../../companies/__tests__/companies-pages-fixture")
  ).queries.people,
}));
vi.mock(
  "@/features/contacts/services/commands/archive-person-command",
  async () => ({
    archivePersonCommand: (
      await import("@/features/contacts/components/__tests__/contacts-ui-fixture")
    ).commands.archivePerson,
  }),
);
vi.mock(
  "@/features/contacts/services/commands/restore-person-command",
  async () => ({
    restorePersonCommand: (
      await import("@/features/contacts/components/__tests__/contacts-ui-fixture")
    ).commands.restorePerson,
  }),
);

import {
  ANNA_ID,
  COMPANY_ID,
  prepareBrowser,
  resetContactsUi,
  type Locale,
} from "@/features/contacts/components/__tests__/contacts-ui-fixture";
import {
  NOT_FOUND,
  queries,
  session,
  showPage,
  signInAs,
  signOut,
} from "../../companies/__tests__/companies-pages-fixture";
import PeoplePage from "../page";

type Search = Record<string, string | string[] | undefined>;

const page = (search: Search = {}, locale: Locale = "en") =>
  PeoplePage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(search),
  });

async function openPage(search: Search = {}, locale: Locale = "en") {
  return showPage(await page(search, locale), locale);
}

const NOBODY = {
  items: [],
  totalItems: 0,
  totalPages: 0,
  currentPage: 1,
  pageSize: 50,
};

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  signInAs("owner");
  queries.people.mockReset().mockResolvedValue({
    items: [
      {
        id: ANNA_ID,
        name: "Anna Zielińska",
        email: "anna@mail.test",
        phone: null,
        companies: [{ id: COMPANY_ID, name: "Northwind Traders" }],
      },
    ],
    totalItems: 1,
    totalPages: 1,
    currentPage: 1,
    pageSize: 50,
  });
});

describe("/contacts/people", () => {
  it("has a heading and the people that the query gives", async () => {
    await openPage();

    expect(
      screen.getByRole("heading", { level: 1, name: "People" }),
    ).toBeInTheDocument();
    const table = within(screen.getByRole("table", { name: "People" }));
    expect(table.getByRole("link", { name: "Anna Zielińska" })).toHaveAttribute(
      "href",
      "/contacts/people/0190a000-0000-7000-8000-0000000000e1",
    );
  });

  it("is in the language of the address", async () => {
    await openPage({}, "pl");

    expect(
      screen.getByRole("heading", { level: 1, name: "Osoby" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Dodaj osobę" })).toHaveAttribute(
      "href",
      "/contacts/people/new",
    );
  });

  it("shows the filters of the address and hands them to the query", async () => {
    await openPage({ search: "anna", archived: "true", sortDir: "desc" });

    expect(screen.getByRole("searchbox")).toHaveValue("anna");
    expect(screen.getByRole("button", { name: "Archived" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      screen.getByRole("button", { name: "Restore: Anna Zielińska" }),
    ).toBeInTheDocument();
    expect(queries.people.mock.calls).toEqual([
      [{ search: "anna", archived: "true", sortDir: "desc" }],
    ]);
  });

  it.each(["owner", "assistant"] as const)(
    "offers a new person to the %s, who may edit",
    async (person) => {
      signInAs(person);
      queries.people.mockResolvedValue(NOBODY);

      await openPage();

      expect(
        screen.getByRole("link", { name: "Add a person" }),
      ).toHaveAttribute("href", "/contacts/people/new");
      expect(
        screen.getByText("No people yet. Add the first one."),
      ).toBeInTheDocument();
    },
  );

  it.each(["reader", "archivist"] as const)(
    "offers no new person to the %s, who may not edit",
    async (person) => {
      signInAs(person);
      queries.people.mockResolvedValue(NOBODY);

      await openPage();

      expect(screen.getByText("No people yet.")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Add a person" })).toBeNull();
    },
  );

  it.each([
    ["owner", 1],
    ["archivist", 1],
    ["assistant", 0],
    ["reader", 0],
  ] as const)(
    "gives the %s this many buttons to archive a person: %i",
    async (person, count) => {
      signInAs(person);

      await openPage();

      expect(
        screen.queryAllByRole("button", { name: "Archive: Anna Zielińska" }),
      ).toHaveLength(count);
    },
  );

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(queries.people).not.toHaveBeenCalled();
  });

  it("does not exist for a person without a role in the organization", async () => {
    const context = await session.resolveOrgContext();
    session.resolveOrgContext.mockResolvedValue({
      ...context,
      orgRole: null as never,
    });

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
    expect(queries.people).not.toHaveBeenCalled();
  });
});
