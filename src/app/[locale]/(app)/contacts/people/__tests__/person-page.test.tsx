import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
vi.mock("@/features/contacts/services/queries/get-person-query", async () => ({
  getPersonQuery: (
    await import("../../companies/__tests__/companies-pages-fixture")
  ).queries.person,
}));
vi.mock(
  "@/features/contacts/services/commands/create-person-command",
  async () =>
    (await import("../../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/update-person-command",
  async () =>
    (await import("../../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/archive-person-command",
  async () =>
    (await import("../../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/restore-person-command",
  async () =>
    (await import("../../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/erase-person-command",
  async () =>
    (await import("../../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/queries/list-entries-query",
  async () => ({
    listEntriesQuery: (
      await import("../../companies/__tests__/companies-pages-fixture")
    ).queries.entries,
  }),
);
vi.mock(
  "@/features/contacts/services/commands/add-entry-command",
  async () =>
    (await import("../../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/update-entry-command",
  async () =>
    (await import("../../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/delete-entry-command",
  async () =>
    (await import("../../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/add-follow-up-command",
  async () =>
    (await import("../../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/update-follow-up-command",
  async () =>
    (await import("../../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/commands/close-follow-up-command",
  async () =>
    (await import("../../companies/__tests__/companies-pages-fixture"))
      .commandModule,
);
vi.mock(
  "@/features/contacts/services/queries/list-open-follow-ups-query",
  async () => ({
    listOpenFollowUpsQuery: (
      await import("../../companies/__tests__/companies-pages-fixture")
    ).queries.followUps,
  }),
);
vi.mock(
  "@/features/contacts/services/queries/get-follow-up-choices-query",
  async () => ({
    getFollowUpChoicesQuery: (
      await import("../../companies/__tests__/companies-pages-fixture")
    ).queries.followUpChoices,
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
  ANNA,
  ANNA_ID,
  CHOICES,
  commands,
  COMPANY_ID,
  prepareBrowser,
  resetContactsUi,
  shownLines,
  type Locale,
} from "@/features/contacts/components/__tests__/contacts-ui-fixture";
import type { PersonDetails } from "@/features/contacts/contracts/person.types";
import { answerQuestion } from "@/test/confirm-dialog";
import {
  NOT_FOUND,
  queries,
  showPage,
  signInAs,
  signOut,
} from "../../companies/__tests__/companies-pages-fixture";
import PersonPage from "../[id]/page";

const MOMENT = new Date("2027-03-01T03:30:00.000Z");

const ACTIVE: PersonDetails = {
  ...ANNA,
  companies: [
    {
      id: COMPANY_ID,
      name: "Northwind Traders",
      jobTitle: "Accountant",
      isPrimary: true,
    },
  ],
};
const ARCHIVED: PersonDetails = { ...ACTIVE, archivedAt: MOMENT };
const ERASED: PersonDetails = {
  ...ANNA,
  name: null,
  firstName: null,
  lastName: null,
  email: null,
  phone: null,
  archivedAt: new Date("2027-01-15T12:00:00.000Z"),
  erasedAt: MOMENT,
};

const page = (locale: Locale = "en") =>
  PersonPage({ params: Promise.resolve({ locale, id: ANNA_ID }) });

function buttons(): string[] {
  return screen
    .queryAllByRole("button")
    .map(
      (element) =>
        element.getAttribute("aria-label") ?? element.textContent ?? "",
    );
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  signInAs("owner");
  queries.person.mockReset().mockResolvedValue(ACTIVE);
  queries.followUps.mockReset().mockResolvedValue([]);
  queries.followUpChoices.mockReset().mockResolvedValue(CHOICES);
  queries.entries
    .mockReset()
    .mockResolvedValue({ entries: [], nextCursor: null });
});

describe("/contacts/people/<id>", () => {
  it("has the name as its heading, a way back and the companies", async () => {
    showPage(await page());

    expect(
      screen.getByRole("heading", { level: 1, name: "Anna Zielińska" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "People" })).toHaveAttribute(
      "href",
      "/contacts/people",
    );
    const companies = within(screen.getByRole("region", { name: "Companies" }));
    expect(
      companies.getByRole("link", { name: "Northwind Traders" }),
    ).toBeInTheDocument();
    expect(queries.person.mock.calls).toEqual([
      ["0190a000-0000-7000-8000-0000000000e1"],
    ]);
  });

  it("does not exist when the query finds no person", async () => {
    queries.person.mockResolvedValue(null);

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
  });

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(queries.person).not.toHaveBeenCalled();
  });

  it.each([
    [
      "owner",
      ACTIVE,
      [
        "Archive: Anna Zielińska",
        "Show the list",
        "Save",
        "Add a follow-up",
        "Add an entry",
        "Remove for good",
      ],
    ],
    [
      "assistant",
      ACTIVE,
      ["Show the list", "Save", "Add a follow-up", "Add an entry"],
    ],
    ["archivist", ACTIVE, ["Archive: Anna Zielińska"]],
    ["eraser", ACTIVE, ["Remove for good"]],
    ["reader", ACTIVE, []],
    ["owner", ARCHIVED, ["Restore: Anna Zielińska", "Remove for good"]],
    ["assistant", ARCHIVED, []],
    ["archivist", ARCHIVED, ["Restore: Anna Zielińska"]],
    ["eraser", ARCHIVED, ["Remove for good"]],
    ["reader", ARCHIVED, []],
  ] as const)(
    "gives the %s only their buttons",
    async (viewer, person, names) => {
      signInAs(viewer);
      queries.person.mockResolvedValue(person);

      showPage(await page());

      expect(buttons()).toEqual(names);
    },
  );

  it.each([
    ["owner", ACTIVE, 7],
    ["assistant", ACTIVE, 7],
    ["reader", ACTIVE, 0],
    ["owner", ARCHIVED, 0],
    ["assistant", ARCHIVED, 0],
  ] as const)(
    "shows the %s the data of the person, with the right number of fields",
    async (viewer, person, count) => {
      signInAs(viewer);
      queries.person.mockResolvedValue(person);

      showPage(await page());

      expect(screen.queryAllByRole("textbox")).toHaveLength(count);
      expect(screen.queryAllByText("anna@mail.test")).toHaveLength(
        count === 0 ? 1 : 0,
      );
    },
  );

  it("shows the address of a person in the archive", async () => {
    queries.person.mockResolvedValue({
      ...ARCHIVED,
      street: "Lipowa 5",
      postalCode: "00-001",
      city: "Warszawa",
      country: "PL",
    });

    const { container } = showPage(await page());

    expect(shownLines(container)).toEqual(
      expect.arrayContaining(["Lipowa 5", "00-001 Warszawa", "Poland"]),
    );
  });

  it("tells when the person was archived, in the time zone of the organization", async () => {
    queries.person.mockResolvedValue(ARCHIVED);

    showPage(await page());

    expect(
      screen.getByText("Archived on 2/28/27, 10:30 PM"),
    ).toBeInTheDocument();
  });

  it("archives this person after a question", async () => {
    const user = userEvent.setup();
    showPage(await page());
    expect(screen.queryByText(/^Archived on/)).toBeNull();

    await user.click(
      screen.getByRole("button", { name: "Archive: Anna Zielińska" }),
    );
    await answerQuestion("Archive this record?", "Archive");

    await waitFor(() =>
      expect(commands.archivePerson).toHaveBeenCalledTimes(1),
    );
    expect(commands.archivePerson.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-0000000000e1",
    });
  });

  it("restores this person when archived", async () => {
    queries.person.mockResolvedValue(ARCHIVED);
    const user = userEvent.setup();
    showPage(await page());

    await user.click(
      screen.getByRole("button", { name: "Restore: Anna Zielińska" }),
    );

    await waitFor(() =>
      expect(commands.restorePerson).toHaveBeenCalledTimes(1),
    );
    expect(commands.restorePerson.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-0000000000e1",
    });
  });
});

describe("the removal of personal data on /contacts/people/<id>", () => {
  it.each([
    ["the last name", ACTIVE, "Zielińska"],
    [
      "the first name when there is no last name",
      { ...ACTIVE, name: "Anna", lastName: null },
      "Anna",
    ],
  ])("asks for %s", async (_, person, typed) => {
    queries.person.mockResolvedValue(person);
    const user = userEvent.setup();
    showPage(await page());
    const section = within(
      screen.getByRole("region", { name: "Remove personal data" }),
    );

    await user.click(section.getByRole("button", { name: "Remove for good" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(
      dialog.getByRole("textbox", { name: `Type ${typed} to confirm*` }),
      typed,
    );
    await user.click(dialog.getByRole("button", { name: "Remove for good" }));

    await waitFor(() => expect(commands.erasePerson).toHaveBeenCalledTimes(1));
    expect(commands.erasePerson.mock.calls[0]?.[0]).toEqual({
      id: "0190a000-0000-7000-8000-0000000000e1",
      typedName: typed,
    });
  });
});

describe("/contacts/people/<id> of a person whose data was removed", () => {
  it.each(["owner", "assistant", "eraser", "reader"] as const)(
    "has for the %s only the day of the removal",
    async (viewer) => {
      signInAs(viewer);
      queries.person.mockResolvedValue(ERASED);

      const { container } = showPage(await page());

      expect(container).toHaveTextContent(
        /^PeopleRemoved personPersonal data removed on 2\/28\/27, 10:30 PM$/,
      );
      expect(
        screen.getByRole("heading", { level: 1, name: "Removed person" }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(screen.queryByRole("button")).toBeNull();
      expect(screen.queryByRole("region")).toBeNull();
    },
  );
});

describe("the sections of other modules on /contacts/people/<id>", () => {
  it.each([
    ["owner", ACTIVE, "user | owner | owner | true"],
    ["assistant", ACTIVE, "user | member | assistant | true"],
    ["reader", ARCHIVED, "user | member | member | true"],
  ] as const)(
    "know the person and the %s who looks",
    async (viewer, person, shown) => {
      signInAs(viewer);
      queries.person.mockResolvedValue(person);

      showPage(await page());

      expect(
        screen.getByRole("region", { name: "contacts.person.sections" }),
      ).toHaveTextContent(
        `{"personId":"0190a000-0000-7000-8000-0000000000e1"}${shown}`,
      );
    },
  );
});

describe("what can be made for the person on /contacts/people/<id>", () => {
  const ACTIONS = { name: "contacts.customer.actions" };
  const PRIVATE: PersonDetails = { ...ACTIVE, companies: [] };

  it.each([
    ["owner", "user | owner | owner | true"],
    ["archivist", "user | member | archivist | true"],
    ["assistant", "user | member | assistant | true"],
    ["reader", "user | member | member | true"],
  ] as const)(
    "knows a person without a company and the %s who looks",
    async (viewer, shown) => {
      signInAs(viewer);
      queries.person.mockResolvedValue(PRIVATE);

      showPage(await page());

      expect(screen.getByRole("region", ACTIONS).textContent).toBe(
        `{"companyId":null,"personId":"0190a000-0000-7000-8000-0000000000e1"}${shown}`,
      );
    },
  );

  it.each([
    ["has a company", ACTIVE, "Anna Zielińska"],
    ["is archived", { ...PRIVATE, archivedAt: MOMENT }, "Anna Zielińska"],
    [
      "has no personal data any more",
      { ...ERASED, companies: [] },
      "Removed person",
    ],
    [
      "has no personal data and is not archived",
      { ...ERASED, companies: [], archivedAt: null },
      "Removed person",
    ],
  ])("is not there when the person %s", async (_, person, title) => {
    queries.person.mockResolvedValue(person);

    showPage(await page());

    expect(
      screen.getByRole("heading", { level: 1, name: title }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", ACTIONS)).toBeNull();
  });
});
