import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { FollowUpListFilters } from "../../contracts/follow-up-list.schemas";
import type { FollowUpCounts } from "../../contracts/follow-up.types";
import { FollowUpFilters } from "../follow-up-filters";
import {
  combobox,
  inContactsApp,
  JAN_ID,
  MARTA_ID,
  NO_ANSWER_ID,
  OWNERS,
  prepareBrowser,
  QUOTE_SENT_ID,
  type Locale,
} from "./contacts-ui-fixture";
import { buttonsOf, COUNTS, MINE } from "./follow-up-list-fixture";
import { clearChoice, pick } from "./follow-ups-fixture";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./contacts-ui-fixture")).routing,
);
vi.mock("../../services/commands/close-follow-up-command", () => ({
  closeFollowUpCommand: vi.fn(),
}));
vi.mock("../../services/commands/add-follow-up-command", () => ({
  addFollowUpCommand: vi.fn(),
}));
vi.mock("../../services/commands/update-follow-up-command", () => ({
  updateFollowUpCommand: vi.fn(),
}));

const setFilter = vi.fn();

function openFilters({
  filters,
  counts,
  userId = MARTA_ID,
  locale,
}: {
  filters?: Partial<FollowUpListFilters>;
  counts?: Partial<FollowUpCounts>;
  userId?: string;
  locale?: Locale;
} = {}) {
  render(
    inContactsApp(
      <FollowUpFilters
        filters={{ ...MINE, ...filters }}
        counts={{ ...COUNTS, ...counts }}
        people={OWNERS}
        userId={userId}
        setFilter={setFilter}
      />,
      { locale },
    ),
  );
  return userEvent.setup();
}

const filterButton = (name: RegExp) => screen.getByRole("button", { name });
const pressed = () =>
  screen
    .getAllByRole("button")
    .filter((element) => element.getAttribute("aria-pressed") === "true")
    .map(({ textContent }) => (textContent ?? "").replace(/\s*\d+$/, ""));

beforeAll(prepareBrowser);

beforeEach(() => {
  setFilter.mockReset();
});

describe("the filter of the person", () => {
  it("offers mine, everyone, no one, and the others without the signed-in person", async () => {
    const user = openFilters();

    await user.click(combobox("Person"));
    await screen.findByRole("option", { name: "Mine" });

    expect(
      screen.getAllByRole("option").map(({ textContent }) => textContent),
    ).toEqual(["Mine", "Everyone", "No one assigned", "Jan Kowalski"]);
  });

  it.each([
    ["mine", "Mine"],
    ["everyone", "Everyone"],
    ["nobody", "No one assigned"],
    [JAN_ID, "Jan Kowalski"],
    [MARTA_ID, "Mine"],
  ])("shows for %s the choice %s", (assignee, label) => {
    openFilters({ filters: { assignee } });

    expect(combobox("Person")).toHaveValue(label);
  });

  it.each([
    ["Everyone", "everyone"],
    ["No one assigned", "nobody"],
    ["Jan Kowalski", "0190a000-0000-7000-8000-0000000000b2"],
  ])("sets %s as %s", async (option, value) => {
    const user = openFilters();

    await pick(user, combobox("Person"), option);

    expect(setFilter.mock.calls).toEqual([["assignee", value]]);
  });

  it("takes the person out of the address for mine", async () => {
    const user = openFilters({ filters: { assignee: "everyone" } });

    await pick(user, combobox("Person"), "Mine");

    expect(setFilter.mock.calls).toEqual([["assignee", null]]);
  });

  it("goes back to mine when the choice is cleared", async () => {
    const user = openFilters({ filters: { assignee: JAN_ID } });

    await clearChoice(user, combobox("Person"));

    expect(setFilter.mock.calls).toEqual([["assignee", null]]);
  });
});

describe("the filter of the day", () => {
  it("has the three states in order with their own numbers, and none is pressed", () => {
    openFilters();

    expect(buttonsOf("When")).toEqual(["Overdue 2", "Today 1", "Later 4"]);
    for (const element of within(
      screen.getByRole("group", { name: "When" }),
    ).getAllByRole("button")) {
      expect(element).toHaveAttribute("aria-pressed", "false");
    }
  });

  it("keeps a state that has nothing", () => {
    openFilters({ counts: { states: { overdue: 0, today: 0, later: 0 } } });

    expect(buttonsOf("When")).toEqual(["Overdue 0", "Today 0", "Later 0"]);
  });

  it.each([
    [/^Overdue\s*2$/, "overdue"],
    [/^Today\s*1$/, "today"],
    [/^Later\s*4$/, "later"],
  ])("sets the state after a click on %s", async (name, state) => {
    const user = openFilters();

    await user.click(filterButton(name));

    expect(setFilter.mock.calls).toEqual([["state", state]]);
  });

  it.each([
    ["overdue", "Overdue", /^Overdue/],
    ["today", "Today", /^Today/],
    ["later", "Later", /^Later/],
  ] as const)(
    "presses only the chosen %s, and a second click removes it",
    async (state, label, name) => {
      const user = openFilters({ filters: { state } });
      expect(pressed()).toEqual([label]);

      await user.click(filterButton(name));

      expect(setFilter.mock.calls).toEqual([["state", null]]);
    },
  );

  it("moves from the pressed state to another one", async () => {
    const user = openFilters({ filters: { state: "overdue" } });

    await user.click(filterButton(/^Today/));

    expect(setFilter.mock.calls).toEqual([["state", "today"]]);
  });
});

describe("the filter of the reason", () => {
  it("has the reasons that have follow-ups and the ones without a reason", () => {
    openFilters();

    expect(buttonsOf("Reason")).toEqual(["No answer 3", "No reason 5"]);
    expect(pressed()).toEqual([]);
  });

  it("keeps the order of the server", () => {
    openFilters({
      counts: {
        reasons: [
          { id: QUOTE_SENT_ID, name: "Quote sent", count: 1 },
          { id: NO_ANSWER_ID, name: "No answer", count: 7 },
        ],
      },
    });

    expect(buttonsOf("Reason")).toEqual([
      "Quote sent 1",
      "No answer 7",
      "No reason 5",
    ]);
  });

  it("hides the ones without a reason when there are none", () => {
    openFilters({ counts: { withoutReason: 0 } });

    expect(buttonsOf("Reason")).toEqual(["No answer 3"]);
  });

  it("keeps a chosen reason that has nothing", async () => {
    const user = openFilters({ filters: { reason: QUOTE_SENT_ID } });
    expect(buttonsOf("Reason")).toEqual([
      "No answer 3",
      "Quote sent 0",
      "No reason 5",
    ]);
    expect(pressed()).toEqual(["Quote sent"]);

    await user.click(filterButton(/^Quote sent/));

    expect(setFilter.mock.calls).toEqual([["reason", null]]);
  });

  it("keeps the chosen follow-ups without a reason when there are none", async () => {
    const user = openFilters({
      filters: { reason: "none" },
      counts: { withoutReason: 0 },
    });
    expect(buttonsOf("Reason")).toEqual(["No answer 3", "No reason 0"]);
    expect(pressed()).toEqual(["No reason"]);

    await user.click(filterButton(/^No reason/));

    expect(setFilter.mock.calls).toEqual([["reason", null]]);
  });

  it.each([
    [/^No answer\s*3$/, "0190a000-0000-7000-8000-0000000000a2"],
    [/^No reason\s*5$/, "none"],
  ])("sets the reason after a click on %s", async (name, reason) => {
    const user = openFilters();

    await user.click(filterButton(name));

    expect(setFilter.mock.calls).toEqual([["reason", reason]]);
  });

  it.each([[[]], [[{ id: NO_ANSWER_ID, name: "No answer", count: 0 }]]])(
    "is not there when nothing has a number: %j",
    (reasons) => {
      openFilters({ counts: { reasons, withoutReason: 0 } });

      expect(screen.queryByRole("group", { name: "Reason" })).toBeNull();
      expect(buttonsOf("When")).toEqual(["Overdue 2", "Today 1", "Later 4"]);
    },
  );
});

describe("the filters in Polish", () => {
  it("have Polish names", async () => {
    const user = openFilters({ locale: "pl" });

    expect(buttonsOf("Kiedy")).toEqual(["Zaległe 2", "Na dziś 1", "Później 4"]);
    expect(buttonsOf("Powód")).toEqual(["No answer 3", "Bez powodu 5"]);
    expect(combobox("Osoba")).toHaveValue("Moje");
    await user.click(combobox("Osoba"));
    await screen.findByRole("option", { name: "Moje" });
    expect(
      screen.getAllByRole("option").map(({ textContent }) => textContent),
    ).toEqual(["Moje", "Wszyscy", "Nikt nie jest przypisany", "Jan Kowalski"]);
  });
});
