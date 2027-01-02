import { screen, waitFor, within } from "@testing-library/react";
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
vi.mock("../../services/commands/add-follow-up-command", async () => ({
  addFollowUpCommand: (await import("./contacts-ui-fixture")).commands
    .addFollowUp,
}));
vi.mock("../../services/commands/update-follow-up-command", async () => ({
  updateFollowUpCommand: (await import("./contacts-ui-fixture")).commands
    .updateFollowUp,
}));
vi.mock("../../services/commands/close-follow-up-command", async () => ({
  closeFollowUpCommand: (await import("./contacts-ui-fixture")).commands
    .closeFollowUp,
}));

import { answerQuestion } from "@/test/confirm-dialog";
import {
  button,
  combobox,
  commands,
  JAN_ID,
  navigate,
  NO_ANSWER_ID,
  prepareBrowser,
  refresh,
  resetContactsUi,
  toast,
} from "./contacts-ui-fixture";
import {
  buttonsOf,
  DONE_LATE_ROW,
  DONE_LATER_ROW,
  DONE_NOW_ROW,
  LATE_ROW,
  LATER_ROW,
  NOW_ROW,
  openList,
} from "./follow-up-list-fixture";
import { findDoneDialog, pick, STALE } from "./follow-ups-fixture";

const NOTHING =
  "Nothing to come back to. Add a follow-up on the page of a company or a person.";
const NONE_FOUND = "No follow-ups match these filters.";

const rows = () => screen.getAllByRole("listitem");
const linksOf = (row: HTMLElement | undefined) =>
  within(row!)
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  current.params = new URLSearchParams();
});

describe("a row of the list of follow-ups", () => {
  it("has the day, the reason and the person, in the order of the server", () => {
    openList({ rows: [LATER_ROW, LATE_ROW, NOW_ROW] });

    const [later, late, now] = rows();
    expect(rows()).toHaveLength(3);
    expect(later).toHaveTextContent("Mar 10, 2027");
    expect(later).toHaveTextContent("Jan Kowalski");
    expect(later).not.toHaveTextContent("No one assigned");
    expect(late).toHaveTextContent("Feb 26, 2027");
    expect(late).toHaveTextContent("Quote sent");
    expect(late).toHaveTextContent("Marta Nowak");
    expect(now).toHaveTextContent("Mar 1, 2027");
    expect(now).toHaveTextContent("No answer");
    expect(now).toHaveTextContent("No one assigned");
  });

  it("has a badge only when it is overdue or for today", () => {
    openList({ rows: [LATE_ROW, NOW_ROW, LATER_ROW] });

    const [late, now, later] = rows().map((row) => within(row));
    expect(late?.getByText("Overdue")).toBeVisible();
    expect(late?.queryByText("Today")).toBeNull();
    expect(now?.getByText("Today")).toBeVisible();
    expect(now?.queryByText("Overdue")).toBeNull();
    for (const badge of ["Overdue", "Today", "Later"]) {
      expect(later?.queryByText(badge)).toBeNull();
    }
  });

  it("takes the state from the server and not from the clock of the browser", () => {
    openList({ rows: [{ ...LATE_ROW, dueOn: "2099-01-01" }] });

    expect(within(rows()[0]!).getByText("Overdue")).toBeVisible();
  });

  it("keeps the day in a time zone far behind", () => {
    openList({ timezone: "America/Los_Angeles" });

    expect(rows()[0]).toHaveTextContent("Feb 26, 2027");
  });

  it("links to the company, the person and the phone", () => {
    openList({
      rows: [
        LATE_ROW,
        NOW_ROW,
        { ...LATE_ROW, id: "only-anna", company: null },
      ],
    });

    const company = [
      "Northwind Traders",
      "/contacts/companies/0190a000-0000-7000-8000-000000000001",
    ];
    const person = [
      "Anna Zielińska",
      "/contacts/people/0190a000-0000-7000-8000-0000000000e1",
    ];
    const phone = ["+48 58 555 01 20", "tel:+48585550120"];
    const [both, onlyCompany, onlyPerson] = rows();
    expect(linksOf(both)).toHaveLength(3);
    expect(linksOf(both)).toEqual(
      expect.arrayContaining([company, person, phone]),
    );
    expect(linksOf(onlyCompany)).toEqual([company]);
    expect(linksOf(onlyPerson)).toHaveLength(2);
    expect(linksOf(onlyPerson)).toEqual(
      expect.arrayContaining([person, phone]),
    );
  });

  it("shows a phone without a number as plain text", () => {
    openList({ rows: [LATER_ROW] });

    expect(screen.getByText("ask at the desk")).toBeVisible();
    expect(screen.getByText("ask at the desk").closest("a")).toBeNull();
  });

  it("shows a note that looks like HTML as typed, with its line breaks", () => {
    openList({ rows: [{ ...LATE_ROW, note: "<b>x</b>\nsecond line" }] });

    const note = screen.getByText(/<b>x<\/b>/);
    expect(note.textContent).toBe("<b>x</b>\nsecond line");
    expect(note).toHaveClass("whitespace-pre-line");
  });

  it("is in the language of the page", () => {
    openList({ locale: "pl", rows: [LATE_ROW, NOW_ROW] });

    const [late, now] = rows().map((row) => within(row));
    expect(rows()[0]).toHaveTextContent("26 lut 2027");
    expect(late?.getByText("Zaległy")).toBeVisible();
    expect(
      late?.getByRole("button", {
        name: "Zrobione: 26 lut 2027, Northwind Traders, Anna Zielińska",
      }),
    ).toBeVisible();
    expect(now?.getByText("Dzisiaj")).toBeVisible();
    expect(now?.getByText("Nikt nie jest przypisany")).toBeVisible();
  });

  it("can be done only by a person who may edit", () => {
    openList({ rows: [LATE_ROW, NOW_ROW], canEdit: false });

    expect(rows()).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /^Done/ })).toBeNull();
  });
});

describe("an empty list of follow-ups", () => {
  it.each(["mine", "everyone", "nobody", JAN_ID])(
    "says that there is nothing to come back to for the person %s",
    (assignee) => {
      openList({ rows: [], filters: { assignee } });

      expect(screen.getByText(NOTHING)).toBeVisible();
      expect(screen.queryByText(NONE_FOUND)).toBeNull();
      expect(screen.queryByRole("listitem")).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Clear the filters" }),
      ).toBeNull();
    },
  );

  it.each([
    ["a reason", { reason: NO_ANSWER_ID }],
    ["no reason", { reason: "none" }],
    ["a state", { state: "later" }],
    ["both", { reason: "none", state: "today" }],
  ] as const)("says that nothing matches %s", (_, filters) => {
    openList({ rows: [], filters });

    expect(screen.getByText(NONE_FOUND)).toBeVisible();
    expect(screen.queryByText(NOTHING)).toBeNull();
    expect(button("Clear the filters")).toBeVisible();
  });

  it("is told in Polish", () => {
    openList({ locale: "pl", rows: [] });

    expect(
      screen.getByText(
        "Nie ma do kogo wracać. Dodaj powrót na stronie firmy lub osoby.",
      ),
    ).toBeVisible();
  });

  it("offers in Polish to clear the filters", () => {
    openList({ locale: "pl", rows: [], filters: { state: "today" } });

    expect(
      screen.getByText("Żaden powrót nie pasuje do tych filtrów."),
    ).toBeVisible();
    expect(button("Wyczyść filtry")).toBeVisible();
  });

  it("is not told next to a follow-up", () => {
    openList();

    expect(screen.queryByText(NOTHING)).toBeNull();
    expect(screen.queryByText(NONE_FOUND)).toBeNull();
  });
});

describe("the address of the list of follow-ups", () => {
  it("loses the reason, the state and the page, and keeps the person and the size of a page", async () => {
    current.params = new URLSearchParams(
      "assignee=everyone&reason=none&state=overdue&page=3&pageSize=20",
    );
    const { user } = openList({
      rows: [],
      filters: { assignee: "everyone", reason: "none", state: "overdue" },
    });

    await user.click(button("Clear the filters"));

    expect(navigate.mock.calls).toEqual([
      ["/contacts/follow-ups?assignee=everyone&pageSize=20"],
    ]);
  });

  it("gets the clicked state next to the other filters, on the first page", async () => {
    current.params = new URLSearchParams("assignee=nobody&reason=none&page=2");
    const { user } = openList({
      filters: { assignee: "nobody", reason: "none" },
    });

    await user.click(screen.getByRole("button", { name: /^Overdue\s*2$/ }));

    expect(navigate.mock.calls).toEqual([
      ["/contacts/follow-ups?assignee=nobody&reason=none&state=overdue"],
    ]);
  });

  it("loses the person for mine", async () => {
    current.params = new URLSearchParams("assignee=everyone&state=today");
    const { user } = openList({
      filters: { assignee: "everyone", state: "today" },
    });

    await pick(user, combobox("Person"), "Mine");

    expect(navigate.mock.calls).toEqual([["/contacts/follow-ups?state=today"]]);
  });

  it("gets the next page next to the filters", async () => {
    current.params = new URLSearchParams("assignee=everyone&state=today");
    const { user } = openList({
      filters: { assignee: "everyone", state: "today" },
      result: { totalItems: 51, totalPages: 2 },
    });

    await user.click(screen.getByRole("button", { name: /next/i }));

    expect(navigate.mock.calls).toEqual([
      ["/contacts/follow-ups?assignee=everyone&state=today&page=2"],
    ]);
  });

  it("does not take the filters away when the list is empty", () => {
    openList({ rows: [], filters: { state: "later" } });

    expect(buttonsOf("When")).toEqual(["Overdue 2", "Today 1", "Later 4"]);
    expect(combobox("Person")).toHaveValue("Mine");
  });
});

describe("a follow-up that is done", () => {
  it("is saved with its version, and the page is loaded again", async () => {
    const { user } = openList({
      rows: [LATE_ROW, NOW_ROW],
      afterRefresh: [LATE_ROW],
    });

    await user.click(button(DONE_NOW_ROW));
    expect(commands.closeFollowUp).not.toHaveBeenCalled();
    await user.click((await findDoneDialog()).save);

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(commands.closeFollowUp).toHaveBeenCalledTimes(1);
    expect(commands.closeFollowUp.mock.calls[0]?.[0]).toStrictEqual({
      id: "0190a000-0000-7000-8000-0000000001f2",
      version: "2027-02-20T09:00:00.222Z",
      outcome: "done",
    });
    expect(toast.success.mock.calls).toEqual([["Follow-up done"]]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("button", { name: DONE_NOW_ROW })).toBeNull();
  });

  it("stays when the window is closed without saving", async () => {
    const { user } = openList();

    await user.click(button(DONE_LATE_ROW));
    const { dialog } = await findDoneDialog();
    await user.click(dialog.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.closeFollowUp).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    await waitFor(() => expect(button(DONE_LATE_ROW)).toHaveFocus());
  });

  it("stays after a refusal", async () => {
    commands.closeFollowUp.mockResolvedValue({
      success: false,
      code: "contacts.follow-up-closed",
      error: "This follow-up is already closed.",
    });
    const { user } = openList();

    await user.click(button(DONE_LATE_ROW));
    await user.click((await findDoneDialog()).save);

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["This follow-up is already closed."],
      ]),
    );
    expect(refresh).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("is loaded again when somebody else changed it first", async () => {
    commands.closeFollowUp.mockResolvedValueOnce(STALE);
    const { user } = openList({
      afterRefresh: [{ ...LATE_ROW, version: "2027-03-01T08:00:00.999Z" }],
    });
    await user.click(button(DONE_LATE_ROW));
    await user.click((await findDoneDialog()).save);
    await user.click(
      await screen.findByRole("button", { name: "Load the current version" }),
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();

    await user.click(button(DONE_LATE_ROW));
    await user.click((await findDoneDialog()).save);
    await waitFor(() =>
      expect(commands.closeFollowUp).toHaveBeenCalledTimes(2),
    );
    expect(commands.closeFollowUp.mock.calls[1]?.[0]).toMatchObject({
      version: "2027-03-01T08:00:00.999Z",
    });
  });

  it("waits for the confirmation in service mode", async () => {
    const { user } = openList({ serviceMode: true });

    await user.click(button(DONE_LATE_ROW));
    await user.click((await findDoneDialog()).save);
    expect(
      await screen.findByRole("alertdialog", { name: "Service mode" }),
    ).toBeVisible();
    expect(commands.closeFollowUp).not.toHaveBeenCalled();
    await answerQuestion("Service mode", "Change");

    await waitFor(() =>
      expect(commands.closeFollowUp).toHaveBeenCalledTimes(1),
    );
    expect(commands.closeFollowUp.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});

describe("the focus after a follow-up is done", () => {
  it.each([
    [
      "the next one",
      DONE_NOW_ROW,
      [LATE_ROW, NOW_ROW, LATER_ROW],
      [LATE_ROW, LATER_ROW],
      DONE_LATER_ROW,
    ],
    [
      "the previous one after the last",
      DONE_LATER_ROW,
      [LATE_ROW, NOW_ROW, LATER_ROW],
      [LATE_ROW, NOW_ROW],
      DONE_NOW_ROW,
    ],
  ])("goes to %s", async (_, pressed, before, afterRefresh, focused) => {
    const { user, answerRefreshLater } = openList({
      rows: before,
      afterRefresh,
    });
    const load = answerRefreshLater();
    await user.click(button(pressed));
    await user.click((await findDoneDialog()).save);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(button(pressed)).toHaveFocus());

    load();

    await waitFor(() => expect(button(focused)).toHaveFocus());
    expect(screen.queryByRole("button", { name: pressed })).toBeNull();
  });

  it("goes to the empty list after the only one", async () => {
    const { user, answerRefreshLater } = openList({ afterRefresh: [] });
    const load = answerRefreshLater();
    await user.click(button(DONE_LATE_ROW));
    await user.click((await findDoneDialog()).save);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(button(DONE_LATE_ROW)).toHaveFocus());

    load();

    await screen.findByText(NOTHING);
    await waitFor(() => expect(document.body).not.toHaveFocus());
    expect(document.activeElement).toHaveTextContent(NOTHING);
  });
});
