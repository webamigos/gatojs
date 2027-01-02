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
import { LATE } from "@/features/contacts/components/__tests__/follow-ups-fixture";
import {
  queries,
  showPage,
  signInAs,
  signOut,
} from "../companies/__tests__/companies-pages-fixture";
import CompanyPage from "../companies/[id]/page";
import PersonPage from "../people/[id]/page";

const MOMENT = new Date("2027-03-01T03:30:00.000Z");

const companyPage = () =>
  CompanyPage({ params: Promise.resolve({ locale: "en", id: COMPANY_ID }) });
const personPage = () =>
  PersonPage({ params: Promise.resolve({ locale: "en", id: ANNA_ID }) });

const card = () => screen.getByRole("region", { name: "Follow-ups" });

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  signInAs("owner");
  queries.owners.mockReset().mockResolvedValue(OWNERS);
  queries.groupOptions.mockReset().mockResolvedValue(GROUPS);
  queries.companyPeople.mockReset().mockResolvedValue([]);
  queries.company.mockReset().mockResolvedValue(NORTHWIND);
  queries.person.mockReset().mockResolvedValue(ANNA);
  queries.followUps.mockReset().mockResolvedValue([LATE]);
  queries.followUpChoices.mockReset().mockResolvedValue(CHOICES);
  queries.entries
    .mockReset()
    .mockResolvedValue({ entries: [], nextCursor: null });
});

describe.each([
  [
    "company",
    companyPage,
    { companyId: COMPANY_ID },
    { companyId: COMPANY_ID, personId: null },
    "Anna Zielińska",
  ],
  [
    "person",
    personPage,
    { personId: ANNA_ID },
    { companyId: null, personId: ANNA_ID },
    "Northwind Traders",
  ],
] as const)(
  "the follow-ups on the page of a %s",
  (_kind, page, about, parties, other) => {
    it("are the ones of this record, above the history", async () => {
      showPage(await page());

      expect(card()).toHaveTextContent("Feb 26, 2027");
      expect(
        within(card()).getByRole("link", { name: other }),
      ).toBeInTheDocument();
      expect(queries.followUps.mock.calls).toEqual([[about]]);
      expect(
        screen
          .getAllByRole("region")
          .map(
            (region) =>
              within(region).getByRole("heading", { level: 2 }).textContent,
          )
          .filter((title) =>
            ["Follow-ups", "History of contact"].includes(title ?? ""),
          ),
      ).toEqual(["Follow-ups", "History of contact"]);
    });

    it("get a new one about this record, for the person who adds it", async () => {
      const user = userEvent.setup();
      queries.followUps.mockResolvedValue([
        { ...LATE, dueOn: "2999-01-01", state: "later" },
      ]);
      showPage(await page());

      await user.click(
        within(card()).getByRole("button", { name: "Add a follow-up" }),
      );
      const dialog = within(
        await screen.findByRole("dialog", { name: "New follow-up" }),
      );
      expect(
        dialog.getByRole("combobox", { name: /^Who does it/ }),
      ).toHaveValue("Marta Nowak");
      const nextYear = new Date().getUTCFullYear() + 1;
      await user.type(
        dialog.getByRole("textbox", { name: /^Come back on/ }),
        `6/15/${nextYear}`,
      );
      await user.click(dialog.getByRole("button", { name: "Save" }));

      await waitFor(() =>
        expect(commands.addFollowUp).toHaveBeenCalledTimes(1),
      );
      expect(commands.addFollowUp.mock.calls[0]?.[0]).toMatchObject(parties);
    });

    it.each([
      ["owner", null, 4, 1],
      ["assistant", null, 4, 1],
      ["organizer", null, 0, 0],
      ["reader", null, 0, 0],
      ["archivist", null, 0, 0],
      ["owner", MOMENT, 0, 0],
      ["assistant", MOMENT, 0, 0],
    ] as const)(
      "have for the %s of a record archived at %s this many buttons: %i, and ask for the choices: %i",
      async (viewer, archivedAt, count, asked) => {
        signInAs(viewer);
        queries.company.mockResolvedValue({ ...NORTHWIND, archivedAt });
        queries.person.mockResolvedValue({ ...ANNA, archivedAt });

        showPage(await page());

        expect(card()).toHaveTextContent("Feb 26, 2027");
        expect(within(card()).queryAllByRole("button")).toHaveLength(count);
        expect(queries.followUpChoices).toHaveBeenCalledTimes(asked);
      },
    );

    it.each([
      ["owner", null, 1],
      ["owner", MOMENT, 1],
      ["assistant", null, 0],
      ["reader", null, 0],
    ] as const)(
      "link the %s of a record archived at %s to the reasons this many times: %i",
      async (viewer, archivedAt, count) => {
        signInAs(viewer);
        queries.company.mockResolvedValue({ ...NORTHWIND, archivedAt });
        queries.person.mockResolvedValue({ ...ANNA, archivedAt });

        showPage(await page());

        expect(
          within(card()).queryAllByRole("link", {
            name: "Change the list of reasons",
          }),
        ).toHaveLength(count);
      },
    );

    it("are not read when the record is not there or nobody is signed in", async () => {
      queries.company.mockResolvedValue(null);
      queries.person.mockResolvedValue(null);
      await expect(page()).rejects.toThrow();
      signOut();
      await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");

      expect(queries.followUps).not.toHaveBeenCalled();
      expect(queries.followUpChoices).not.toHaveBeenCalled();
    });
  },
);

describe("the page of a person whose data was removed", () => {
  it("has no follow-ups", async () => {
    queries.person.mockResolvedValue({
      ...ANNA,
      name: null,
      archivedAt: MOMENT,
      erasedAt: MOMENT,
    });

    showPage(await personPage());

    expect(screen.queryByRole("region", { name: "Follow-ups" })).toBeNull();
    expect(queries.followUps).not.toHaveBeenCalled();
    expect(queries.followUpChoices).not.toHaveBeenCalled();
  });
});
