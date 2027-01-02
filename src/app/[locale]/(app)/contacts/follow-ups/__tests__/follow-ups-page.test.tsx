import { screen } from "@testing-library/react";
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
vi.mock(
  "@/features/contacts/services/queries/list-follow-ups-query",
  async () => ({
    listFollowUpsQuery: (
      await import("../../companies/__tests__/companies-pages-fixture")
    ).queries.followUpList,
  }),
);
vi.mock(
  "@/features/contacts/services/queries/count-follow-ups-query",
  async () => ({
    countFollowUpsQuery: (
      await import("../../companies/__tests__/companies-pages-fixture")
    ).queries.followUpCounts,
  }),
);
vi.mock("@/features/contacts/services/queries/list-owners-query", async () => ({
  listOwnersQuery: (
    await import("../../companies/__tests__/companies-pages-fixture")
  ).queries.owners,
}));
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

import userEvent from "@testing-library/user-event";
import {
  combobox,
  OWNERS,
  prepareBrowser,
  resetContactsUi,
  type Locale,
} from "@/features/contacts/components/__tests__/contacts-ui-fixture";
import {
  buttonsOf,
  COUNTS,
  DONE_LATE_ROW,
  LATE_ROW,
  pageOf,
} from "@/features/contacts/components/__tests__/follow-up-list-fixture";
import {
  NOT_FOUND,
  queries,
  session,
  showPage,
  signInAs,
  signOut,
} from "../../companies/__tests__/companies-pages-fixture";
import FollowUpsPage from "../page";

type Search = Record<string, string | string[] | undefined>;

const SIGNED_IN = {
  value: "0190a000-0000-7000-8000-0000000000c1",
  label: "Zofia Lis",
};

const page = (search: Search = {}, locale: Locale = "en") =>
  FollowUpsPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(search),
  });

async function openPage(search: Search = {}, locale: Locale = "en") {
  return showPage(await page(search, locale), locale);
}

const pressed = () =>
  screen
    .getAllByRole("button")
    .filter((element) => element.getAttribute("aria-pressed") === "true")
    .map(({ textContent }) => (textContent ?? "").replace(/\s*\d+$/, ""));

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  signInAs("owner");
  queries.followUpList.mockReset().mockResolvedValue(pageOf([LATE_ROW]));
  queries.followUpCounts.mockReset().mockResolvedValue(COUNTS);
  queries.owners.mockReset().mockResolvedValue([...OWNERS, SIGNED_IN]);
});

describe("/contacts/follow-ups", () => {
  it.each([
    ["en", "Follow-ups", "Feb 26, 2027", "When", "Overdue 2"],
    ["pl", "Powroty", "26 lut 2027", "Kiedy", "Zaległe 2"],
  ] as const)(
    "has in %s the heading %s, the follow-ups and the numbers",
    async (locale, title, day, group, overdue) => {
      await openPage({}, locale);

      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toBeInTheDocument();
      expect(screen.getByRole("listitem")).toHaveTextContent(day);
      expect(buttonsOf(group)[0]).toBe(overdue);
    },
  );

  it("opens with the follow-ups of the signed-in person, who is not in the list of people twice", async () => {
    await openPage();
    const user = userEvent.setup();

    expect(combobox("Person")).toHaveValue("Mine");
    expect(pressed()).toEqual([]);
    await user.click(combobox("Person"));
    await screen.findByRole("option", { name: "Mine" });
    expect(
      screen.getAllByRole("option").map(({ textContent }) => textContent),
    ).toEqual([
      "Mine",
      "Everyone",
      "No one assigned",
      "Jan Kowalski",
      "Marta Nowak",
    ]);
  });

  it("shows the filters of the address and hands them to the list and to the numbers", async () => {
    await openPage({
      assignee: "nobody",
      reason: "none",
      state: "today",
      page: "2",
    });

    expect(combobox("Person")).toHaveValue("No one assigned");
    expect(pressed()).toEqual(["Today", "No reason"]);
    const address = {
      assignee: "nobody",
      reason: "none",
      state: "today",
      page: "2",
    };
    expect(queries.followUpList.mock.calls).toEqual([[address]]);
    expect(queries.followUpCounts.mock.calls).toEqual([[address]]);
  });

  it("opens with mine for a person repeated in the address", async () => {
    await openPage({ assignee: ["everyone", "nobody"], state: "soon" });

    expect(combobox("Person")).toHaveValue("Mine");
    expect(pressed()).toEqual([]);
  });

  it.each([
    ["owner", 1],
    ["organizer", 1],
    ["assistant", 0],
    ["reader", 0],
  ] as const)(
    "links the %s to the reasons this many times: %i",
    async (person, count) => {
      signInAs(person);

      await openPage();

      const links = screen.queryAllByRole("link", { name: "Reasons" });
      expect(links.map((link) => link.getAttribute("href"))).toEqual(
        ["/contacts/follow-up-reasons"].slice(0, count),
      );
    },
  );

  it.each([
    ["owner", 1],
    ["assistant", 1],
    ["organizer", 0],
    ["reader", 0],
  ] as const)(
    "gives the %s this many buttons to close a follow-up: %i",
    async (person, count) => {
      signInAs(person);

      await openPage();

      expect(screen.getByRole("listitem")).toHaveTextContent("Feb 26, 2027");
      expect(
        screen.queryAllByRole("button", { name: DONE_LATE_ROW }),
      ).toHaveLength(count);
    },
  );

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(queries.followUpList).not.toHaveBeenCalled();
    expect(queries.followUpCounts).not.toHaveBeenCalled();
    expect(queries.owners).not.toHaveBeenCalled();
  });

  it("does not exist for a person without a role in the organization", async () => {
    const context = await session.resolveOrgContext();
    session.resolveOrgContext.mockResolvedValue({
      ...context,
      orgRole: null as never,
    });

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
    expect(queries.followUpList).not.toHaveBeenCalled();
    expect(queries.followUpCounts).not.toHaveBeenCalled();
    expect(queries.owners).not.toHaveBeenCalled();
  });
});
