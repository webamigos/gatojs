import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("../companies/__tests__/companies-pages-fixture")).pageIntl,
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
  ...(await import("../companies/__tests__/companies-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("../companies/__tests__/companies-pages-fixture")).registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("../companies/__tests__/companies-pages-fixture")).session,
}));
vi.mock("@/features/contacts/services/queries/list-owners-query", async () => ({
  listOwnersQuery: (
    await import("../companies/__tests__/companies-pages-fixture")
  ).queries.owners,
}));
vi.mock(
  "@/features/contacts/services/queries/list-group-options-query",
  async () => ({
    listGroupOptionsQuery: (
      await import("../companies/__tests__/companies-pages-fixture")
    ).queries.groupOptions,
  }),
);
vi.mock(
  "@/features/contacts/services/queries/list-company-people-query",
  async () => ({
    listCompanyPeopleQuery: (
      await import("../companies/__tests__/companies-pages-fixture")
    ).queries.companyPeople,
  }),
);
vi.mock(
  "@/features/contacts/services/commands/create-person-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/link-person-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/unlink-person-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/set-primary-person-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock("@/features/contacts/services/queries/get-company-query", async () => ({
  getCompanyQuery: (
    await import("../companies/__tests__/companies-pages-fixture")
  ).queries.company,
}));
vi.mock(
  "@/features/contacts/services/commands/create-company-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/update-company-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/archive-company-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/restore-company-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/queries/list-entries-query",
  async () => ({
    listEntriesQuery: (
      await import("../companies/__tests__/companies-pages-fixture")
    ).queries.entries,
  }),
);
vi.mock(
  "@/features/contacts/services/commands/add-entry-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/update-entry-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/delete-entry-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock("@/features/contacts/services/queries/get-person-query", async () => ({
  getPersonQuery: (
    await import("../companies/__tests__/companies-pages-fixture")
  ).queries.person,
}));
vi.mock(
  "@/features/contacts/services/commands/update-person-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/archive-person-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/restore-person-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/erase-person-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/add-follow-up-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/update-follow-up-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/close-follow-up-command",
  async () =>
    (await import("../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/queries/list-open-follow-ups-query",
  async () => ({
    listOpenFollowUpsQuery: (
      await import("../companies/__tests__/companies-pages-fixture")
    ).queries.followUps,
  }),
);
vi.mock(
  "@/features/contacts/services/queries/get-follow-up-choices-query",
  async () => ({
    getFollowUpChoicesQuery: (
      await import("../companies/__tests__/companies-pages-fixture")
    ).queries.followUpChoices,
  }),
);
vi.mock("@/shared/components/slot", () => ({ Slot: () => null }));

import {
  ANNA,
  ANNA_ID,
  CHOICES,
  commands,
  COMPANY_ID,
  GROUPS,
  NORTHWIND,
  OWNERS,
  prepareBrowser,
  resetContactsUi,
} from "@/features/contacts/components/__tests__/contacts-ui-fixture";
import type { EntryView } from "@/features/contacts/contracts/entry.types";
import {
  queries,
  showPage,
  signInAs,
  signOut,
} from "../companies/__tests__/companies-pages-fixture";
import CompanyPage from "../companies/[id]/page";
import PersonPage from "../people/[id]/page";

const MOMENT = new Date("2027-03-01T03:30:00.000Z");

const ENTRY: EntryView = {
  id: "0190a000-0000-7000-8000-0000000000f1",
  version: "2027-03-01T09:00:00.000Z",
  kind: "call",
  text: "Asked for a quote",
  occurredAt: "2027-03-01T03:30:00.000Z",
  authorName: "Marek Lis",
  canChange: true,
  company: { id: COMPANY_ID, name: "Northwind Traders" },
  person: { id: ANNA_ID, name: "Anna Zielińska" },
};

const companyPage = () =>
  CompanyPage({ params: Promise.resolve({ locale: "en", id: COMPANY_ID }) });
const personPage = () =>
  PersonPage({ params: Promise.resolve({ locale: "en", id: ANNA_ID }) });

const history = () =>
  within(screen.getByRole("region", { name: "History of contact" }));

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  signInAs("owner");
  queries.owners.mockReset().mockResolvedValue(OWNERS);
  queries.groupOptions.mockReset().mockResolvedValue(GROUPS);
  queries.companyPeople.mockReset().mockResolvedValue([]);
  queries.company.mockReset().mockResolvedValue(NORTHWIND);
  queries.person.mockReset().mockResolvedValue(ANNA);
  queries.followUps.mockReset().mockResolvedValue([]);
  queries.followUpChoices.mockReset().mockResolvedValue(CHOICES);
  queries.entries
    .mockReset()
    .mockResolvedValue({ entries: [ENTRY], nextCursor: null });
});

describe.each([
  ["company", companyPage, { companyId: COMPANY_ID }],
  ["person", personPage, { personId: ANNA_ID }],
] as const)("the history on the page of a %s", (kind, page, about) => {
  it("is the one of this record", async () => {
    showPage(await page());

    expect(history().getByText("Asked for a quote")).toBeInTheDocument();
    expect(queries.entries.mock.calls).toEqual([[about]]);
  });

  it("gets a new entry about this record", async () => {
    const user = userEvent.setup();
    showPage(await page());

    await user.click(history().getByRole("button", { name: "Add an entry" }));
    const dialog = within(
      await screen.findByRole("dialog", { name: "New entry" }),
    );
    await user.type(
      dialog.getByRole("textbox", { name: /^What happened/ }),
      "Called",
    );
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(commands.addEntry).toHaveBeenCalledTimes(1));
    expect(commands.addEntry.mock.calls[0]?.[0]).toMatchObject({
      text: "Called",
      ...about,
    });
  });

  it.each([
    ["owner", null, 3],
    ["assistant", null, 3],
    ["reader", null, 0],
    ["archivist", null, 0],
    ["owner", MOMENT, 0],
    ["assistant", MOMENT, 0],
  ] as const)(
    "has for the %s of a record archived at %s this many buttons: %i",
    async (viewer, archivedAt, count) => {
      signInAs(viewer);
      queries.company.mockResolvedValue({ ...NORTHWIND, archivedAt });
      queries.person.mockResolvedValue({ ...ANNA, archivedAt });

      showPage(await page());

      expect(history().getByText("Asked for a quote")).toBeInTheDocument();
      expect(history().queryAllByRole("button")).toHaveLength(count);
    },
  );

  it("is not read when the record is not there or nobody is signed in", async () => {
    queries.company.mockResolvedValue(null);
    queries.person.mockResolvedValue(null);
    await expect(page()).rejects.toThrow();
    signOut();
    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");

    expect(queries.entries, kind).not.toHaveBeenCalled();
  });
});

describe("the page of a person whose data was removed", () => {
  it("has no history", async () => {
    queries.person.mockResolvedValue({
      ...ANNA,
      name: null,
      archivedAt: MOMENT,
      erasedAt: MOMENT,
    });

    showPage(await personPage());

    expect(
      screen.queryByRole("region", { name: "History of contact" }),
    ).toBeNull();
    expect(queries.entries).not.toHaveBeenCalled();
  });
});

describe("the removal of personal data on the page of a person", () => {
  it("says on the page and in the dialog how many entries go away", async () => {
    queries.person.mockResolvedValue({ ...ANNA, entryCount: 2 });
    const user = userEvent.setup();
    showPage(await personPage());
    const section = screen.getByRole("region", {
      name: "Remove personal data",
    });
    const text =
      "2 entries about this person in the history of contact will also be removed.";
    expect(section).toHaveTextContent(text);
    expect(section).toHaveTextContent(
      "Follow-ups with this person will also be removed.",
    );

    await user.click(
      within(section).getByRole("button", { name: "Remove for good" }),
    );

    expect(await screen.findByRole("dialog")).toHaveAccessibleDescription(
      expect.stringContaining(text),
    );
  });
});
