import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
  "@/features/contacts/services/queries/list-company-people-query",
  async () => ({
    listCompanyPeopleQuery: (await import("./companies-pages-fixture")).queries
      .companyPeople,
  }),
);
vi.mock(
  "@/features/contacts/services/commands/create-person-command",
  async () => (await import("./companies-pages-fixture")).commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/link-person-command",
  async () => (await import("./companies-pages-fixture")).commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/unlink-person-command",
  async () => (await import("./companies-pages-fixture")).commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/set-primary-person-command",
  async () => (await import("./companies-pages-fixture")).commandModule,
);
vi.mock("@/features/contacts/services/queries/get-company-query", async () => ({
  getCompanyQuery: (await import("./companies-pages-fixture")).queries.company,
}));
vi.mock(
  "@/features/contacts/services/commands/create-company-command",
  async () => (await import("./companies-pages-fixture")).commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/update-company-command",
  async () => (await import("./companies-pages-fixture")).commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/archive-company-command",
  async () => (await import("./companies-pages-fixture")).commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/restore-company-command",
  async () => (await import("./companies-pages-fixture")).commandModule,
);
vi.mock(
  "@/features/contacts/services/queries/list-entries-query",
  async () => ({
    listEntriesQuery: (await import("./companies-pages-fixture")).queries
      .entries,
  }),
);
vi.mock(
  "@/features/contacts/services/commands/add-entry-command",
  async () => (await import("./companies-pages-fixture")).commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/update-entry-command",
  async () => (await import("./companies-pages-fixture")).commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/delete-entry-command",
  async () => (await import("./companies-pages-fixture")).commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/add-follow-up-command",
  async () => (await import("./companies-pages-fixture")).commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/update-follow-up-command",
  async () => (await import("./companies-pages-fixture")).commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/close-follow-up-command",
  async () => (await import("./companies-pages-fixture")).commandModule,
);
vi.mock(
  "@/features/contacts/services/queries/list-open-follow-ups-query",
  async () => ({
    listOpenFollowUpsQuery: (await import("./companies-pages-fixture")).queries
      .followUps,
  }),
);
vi.mock(
  "@/features/contacts/services/queries/get-follow-up-choices-query",
  async () => ({
    getFollowUpChoicesQuery: (await import("./companies-pages-fixture")).queries
      .followUpChoices,
  }),
);
vi.mock("@/shared/components/slot", () => ({
  Slot: ({
    id,
    context,
    viewer,
  }: {
    id: string;
    context: unknown;
    viewer: {
      userRole: string;
      orgRole: string;
      memberRole?: string;
      multiOrg: boolean;
    };
  }) => (
    <section aria-label={id}>
      <p>{JSON.stringify(context)}</p>
      <p>
        {[
          viewer.userRole,
          viewer.orgRole,
          viewer.memberRole,
          String(viewer.multiOrg),
        ].join(" | ")}
      </p>
    </section>
  ),
}));

import {
  ANNA_ID,
  CHOICES,
  commands,
  COMPANY_ID,
  GROUPS,
  NORTHWIND,
  OWNERS,
  prepareBrowser,
  resetContactsUi,
  type Locale,
} from "@/features/contacts/components/__tests__/contacts-ui-fixture";
import CompanyPage from "../[id]/page";
import { queries, showPage, signInAs } from "./companies-pages-fixture";

const ARCHIVED = {
  ...NORTHWIND,
  archivedAt: new Date("2027-03-01T03:30:00.000Z"),
};

const ANNA_OF_NORTHWIND = {
  id: ANNA_ID,
  name: "Anna Zielińska",
  email: "anna@mail.test",
  phone: null,
  jobTitle: "Accountant",
  isPrimary: false,
};

const page = (locale: Locale = "en") =>
  CompanyPage({ params: Promise.resolve({ locale, id: COMPANY_ID }) });

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  signInAs("owner");
  queries.owners.mockReset().mockResolvedValue(OWNERS);
  queries.groupOptions.mockReset().mockResolvedValue(GROUPS);
  queries.companyPeople.mockReset().mockResolvedValue([ANNA_OF_NORTHWIND]);
  queries.company.mockReset().mockResolvedValue(NORTHWIND);
  queries.followUps.mockReset().mockResolvedValue([]);
  queries.followUpChoices.mockReset().mockResolvedValue(CHOICES);
  queries.entries
    .mockReset()
    .mockResolvedValue({ entries: [], nextCursor: null });
});

describe("the people on /contacts/companies/<id>", () => {
  it("are the people of this company", async () => {
    showPage(await page());

    const people = within(screen.getByRole("region", { name: "People" }));
    expect(
      people.getByRole("link", { name: "Anna Zielińska" }),
    ).toHaveAttribute(
      "href",
      "/contacts/people/0190a000-0000-7000-8000-0000000000e1",
    );
    expect(queries.companyPeople.mock.calls).toEqual([
      ["0190a000-0000-7000-8000-000000000001"],
    ]);
  });

  it("are made main in this company", async () => {
    const user = userEvent.setup();
    showPage(await page());

    await user.click(
      screen.getByRole("button", { name: "Make main: Anna Zielińska" }),
    );

    await waitFor(() => expect(commands.setPrimary).toHaveBeenCalledTimes(1));
    expect(commands.setPrimary.mock.calls[0]?.[0]).toEqual({
      companyId: "0190a000-0000-7000-8000-000000000001",
      personId: "0190a000-0000-7000-8000-0000000000e1",
    });
  });

  it.each([
    ["owner", null, 5],
    ["assistant", null, 5],
    ["reader", null, 0],
    ["archivist", null, 0],
    ["owner", ARCHIVED.archivedAt, 0],
    ["assistant", ARCHIVED.archivedAt, 0],
  ] as const)(
    "give the %s of a company archived at %s this many buttons: %i",
    async (person, archivedAt, count) => {
      signInAs(person);
      queries.company.mockResolvedValue({ ...NORTHWIND, archivedAt });

      showPage(await page());

      const people = within(screen.getByRole("region", { name: "People" }));
      expect(people.getByText("Anna Zielińska")).toBeInTheDocument();
      expect(people.queryAllByRole("button")).toHaveLength(count);
    },
  );
});
