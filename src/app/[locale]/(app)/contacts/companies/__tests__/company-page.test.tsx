import { screen, waitFor } from "@testing-library/react";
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
  OTHER_COMPANY_ID,
  OWNERS,
  prepareBrowser,
  resetContactsUi,
  type Locale,
} from "@/features/contacts/components/__tests__/contacts-ui-fixture";
import { answerQuestion } from "@/test/confirm-dialog";
import CompanyPage from "../[id]/page";
import {
  NOT_FOUND,
  queries,
  showPage,
  signInAs,
  signOut,
} from "./companies-pages-fixture";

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

function expectForm(): void {
  expect(screen.getByRole("textbox", { name: /^Name/ })).toHaveValue(
    "Northwind Traders",
  );
  expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
}

function expectOnlyData(): void {
  expect(screen.getByText("ABC/1")).toBeInTheDocument();
  expect(screen.getByText("office@mail.test")).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
}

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

describe("/contacts/companies/<id>", () => {
  it("has the name as its heading and a way back to the list", async () => {
    showPage(await page());

    expect(
      screen.getByRole("heading", { level: 1, name: "Northwind Traders" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Companies" })).toHaveAttribute(
      "href",
      "/contacts/companies",
    );
    expect(queries.company.mock.calls).toEqual([
      ["0190a000-0000-7000-8000-000000000001"],
    ]);
  });

  it("does not exist when the query finds no company", async () => {
    queries.company.mockResolvedValue(null);

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
    expect(queries.companyPeople).not.toHaveBeenCalled();
  });

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(queries.company).not.toHaveBeenCalled();
    expect(queries.companyPeople).not.toHaveBeenCalled();
  });

  it("shows a name that looks like HTML as text", async () => {
    queries.company.mockResolvedValue({ ...NORTHWIND, name: "<b>Bold</b>" });

    showPage(await page());

    expect(
      screen.getByRole("heading", { level: 1, name: "<b>Bold</b>" }),
    ).toBeInTheDocument();
  });

  it.each(["owner", "assistant"] as const)(
    "is a form for the %s, who may edit",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expectForm();
      expect(screen.queryByText(/^Archived on/)).toBeNull();
    },
  );

  it.each(["reader", "archivist"] as const)(
    "has only the data for the %s, who may not edit",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expectOnlyData();
    },
  );
});

describe("/contacts/companies/<id> of an archived company", () => {
  beforeEach(() => {
    queries.company.mockResolvedValue(ARCHIVED);
  });

  it("has only the data, also for a person who may edit", async () => {
    showPage(await page());

    expectOnlyData();
  });

  it("has the moment of archiving in the time zone of the organization", async () => {
    showPage(await page());

    expect(
      screen.getByText("Archived on 2/28/27, 10:30 PM"),
    ).toBeInTheDocument();
  });

  it("has a link to the better company", async () => {
    queries.company.mockResolvedValue({
      ...ARCHIVED,
      duplicateOf: { id: OTHER_COMPANY_ID, name: "Contoso" },
    });

    showPage(await page());

    expect(screen.getByRole("link", { name: "Contoso" })).toHaveAttribute(
      "href",
      "/contacts/companies/0190a000-0000-7000-8000-000000000002",
    );
  });
});

describe("archiving on /contacts/companies/<id>", () => {
  it("archives this company after a question", async () => {
    const user = userEvent.setup();
    showPage(await page());

    await user.click(
      screen.getByRole("button", { name: "Archive: Northwind Traders" }),
    );
    await answerQuestion("Archive this record?", "Archive");

    await waitFor(() => expect(commands.archive).toHaveBeenCalledTimes(1));
    expect(commands.archive.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000001",
    });
    expect(commands.restore).not.toHaveBeenCalled();
  });

  it("restores this company when it is archived", async () => {
    queries.company.mockResolvedValue(ARCHIVED);
    const user = userEvent.setup();
    showPage(await page());

    await user.click(
      screen.getByRole("button", { name: "Restore: Northwind Traders" }),
    );

    await waitFor(() => expect(commands.restore).toHaveBeenCalledTimes(1));
    expect(commands.restore.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000001",
    });
    expect(commands.archive).not.toHaveBeenCalled();
  });

  it.each([
    ["owner", null, ["Archive: Northwind Traders"]],
    ["archivist", null, ["Archive: Northwind Traders"]],
    ["assistant", null, []],
    ["reader", null, []],
    ["owner", ARCHIVED.archivedAt, ["Restore: Northwind Traders"]],
    ["archivist", ARCHIVED.archivedAt, ["Restore: Northwind Traders"]],
    ["assistant", ARCHIVED.archivedAt, []],
    ["reader", ARCHIVED.archivedAt, []],
  ] as const)(
    "gives the %s of a company archived at %s the buttons %j",
    async (person, archivedAt, names) => {
      signInAs(person);
      queries.company.mockResolvedValue({ ...NORTHWIND, archivedAt });

      showPage(await page());

      expect(
        screen
          .queryAllByRole("button", { name: /^(Archive|Restore): / })
          .map((button) => button.getAttribute("aria-label")),
      ).toEqual(names);
    },
  );
});

describe("the sections of other modules on /contacts/companies/<id>", () => {
  it.each([
    ["owner", NORTHWIND, "user | owner | owner | true"],
    ["assistant", NORTHWIND, "user | member | assistant | true"],
    ["reader", NORTHWIND, "user | member | member | true"],
    ["reader", ARCHIVED, "user | member | member | true"],
  ] as const)(
    "know the company and the %s who looks at it",
    async (person, company, viewer) => {
      signInAs(person);
      queries.company.mockResolvedValue(company);

      showPage(await page());

      const sections = screen.getByRole("region", {
        name: "contacts.company.sections",
      });
      expect(sections).toHaveTextContent(
        `{"companyId":"0190a000-0000-7000-8000-000000000001"}${viewer}`,
      );
    },
  );
});

describe("what can be made for the company on /contacts/companies/<id>", () => {
  const ACTIONS = { name: "contacts.customer.actions" };

  it.each([
    ["owner", "user | owner | owner | true"],
    ["archivist", "user | member | archivist | true"],
    ["assistant", "user | member | assistant | true"],
    ["reader", "user | member | member | true"],
  ] as const)(
    "knows the company, no person and the %s who looks at it",
    async (person, viewer) => {
      signInAs(person);

      showPage(await page());

      expect(screen.getByRole("region", ACTIONS).textContent).toBe(
        `{"companyId":"0190a000-0000-7000-8000-000000000001","personId":null}${viewer}`,
      );
    },
  );

  it("stands in the header of the page, next to Archive", async () => {
    showPage(await page());

    const actions = screen.getByRole("region", ACTIONS);
    const header = screen
      .getByRole("heading", { level: 1, name: "Northwind Traders" })
      .closest("header");
    expect(header).toContainElement(actions);
    expect(header).toContainElement(
      screen.getByRole("button", { name: "Archive: Northwind Traders" }),
    );
  });

  it.each(["owner", "reader"] as const)(
    "is not there for the %s of an archived company",
    async (person) => {
      signInAs(person);
      queries.company.mockResolvedValue(ARCHIVED);

      showPage(await page());

      expect(screen.getByText(/^Archived on/)).toBeInTheDocument();
      expect(screen.queryByRole("region", ACTIONS)).toBeNull();
    },
  );
});
