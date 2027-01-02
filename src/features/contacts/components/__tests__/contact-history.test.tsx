import { screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./contacts-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./contacts-ui-fixture")).routing,
);
vi.mock("../../services/commands/add-entry-command", async () => ({
  addEntryCommand: (await import("./contacts-ui-fixture")).commands.addEntry,
}));
vi.mock("../../services/commands/update-entry-command", async () => ({
  updateEntryCommand: (await import("./contacts-ui-fixture")).commands
    .updateEntry,
}));
vi.mock("../../services/commands/delete-entry-command", async () => ({
  deleteEntryCommand: (await import("./contacts-ui-fixture")).commands
    .deleteEntry,
}));

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import {
  ABOUT_PERSON,
  ENTRY,
  history,
  onePage,
  openEntry,
  openHistory,
  rowOf,
  SECOND,
} from "./contact-history-fixture";
import {
  answerLater,
  button,
  CHOICES,
  commands,
  prepareBrowser,
  refresh,
  resetContactsUi,
  toast,
} from "./contacts-ui-fixture";

const STALE = {
  success: false,
  code: "core.record-changed",
  error: "Somebody saved this record first. Your changes are not saved.",
} as const;

const DELETE_QUESTION = "Delete this entry?";

beforeAll(prepareBrowser);

beforeEach(resetContactsUi);

describe("the history of contact", () => {
  it("shows the kind, the text, the author and the time of the organization", () => {
    openHistory({ timezone: "America/New_York" });

    const row = rowOf("Asked for a quote");
    expect(row).toHaveTextContent("Call");
    expect(row).toHaveTextContent("Marek Lis");
    expect(row).toHaveTextContent("2/28/27, 10:30 PM");
  });

  it("shows the time in the language of the page", () => {
    openHistory({ locale: "pl", timezone: "Europe/Warsaw" });

    expect(history("Historia kontaktów").getByText("Rozmowa")).toBeVisible();
    expect(rowOf("Asked for a quote")).toHaveTextContent("1.03.2027, 04:30");
  });

  it("links a company to the person and a person to the company", () => {
    openHistory();
    expect(
      within(rowOf("Asked for a quote"))
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      [
        "Anna Zielińska",
        "/contacts/people/0190a000-0000-7000-8000-0000000000e1",
      ],
    ]);
  });

  it("links the company on the page of a person", () => {
    openHistory({ about: ABOUT_PERSON });

    expect(
      within(rowOf("Asked for a quote"))
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      [
        "Northwind Traders",
        "/contacts/companies/0190a000-0000-7000-8000-000000000001",
      ],
    ]);
  });

  it("has no link for an entry about nobody else", () => {
    openHistory({ page: onePage(SECOND) });

    expect(history().queryByRole("link")).toBeNull();
  });

  it("shows a text that looks like HTML as typed, with its line breaks", () => {
    openHistory({ page: onePage({ ...ENTRY, text: "<b>x</b>\nsecond line" }) });

    const text = screen.getByText(/<b>x<\/b>/);
    expect(text.textContent).toBe("<b>x</b>\nsecond line");
    expect(text.querySelector("b")).toBeNull();
  });

  it("shows the entries in the order of the server", () => {
    openHistory({ page: onePage(SECOND, ENTRY) });

    expect(
      history()
        .getAllByRole("listitem")
        .map(
          (row) => /Second entry|Asked for a quote/.exec(row.textContent)?.[0],
        ),
    ).toEqual(["Second entry", "Asked for a quote"]);
  });
});

describe("an empty history", () => {
  it.each([
    [true, "No contact yet. Write down the first call or meeting."],
    [false, "No contact yet."],
  ])("for a viewer who may edit: %s, says so", (canEdit, text) => {
    openHistory({ page: onePage(), choices: canEdit ? CHOICES : null });

    expect(history().getByText(text)).toBeVisible();
    expect(
      history().queryAllByRole("button", { name: "Add an entry" }),
    ).toHaveLength(canEdit ? 1 : 0);
    expect(history().queryByRole("listitem")).toBeNull();
    expect(history().queryByRole("button", { name: "Show older" })).toBeNull();
  });
});

describe("the buttons of an entry", () => {
  it.each([
    [true, true, 2],
    [true, false, 0],
    [false, true, 0],
    [false, false, 0],
  ])(
    "for a viewer who may edit: %s, and an entry that may be changed: %s",
    (canEdit, canChange, count) => {
      openHistory({
        choices: canEdit ? CHOICES : null,
        page: onePage({ ...ENTRY, canChange }),
      });

      const row = within(rowOf("Asked for a quote"));
      expect(row.queryAllByRole("button")).toHaveLength(count);
      expect(row.queryAllByRole("button", { name: /^Change/ })).toHaveLength(
        count / 2,
      );
      expect(row.queryAllByRole("button", { name: /^Delete/ })).toHaveLength(
        count / 2,
      );
      expect(
        screen.queryAllByRole("button", { name: "Add an entry" }),
      ).toHaveLength(canEdit ? 1 : 0);
    },
  );
});

describe("the names of the buttons of an entry", () => {
  it.each([
    ["en", "Change: Call, 3/1/27, 4:30 AM", "Delete: Call, 3/1/27, 4:30 AM"],
    [
      "pl",
      "Zmień: Rozmowa, 1.03.2027, 04:30",
      "Usuń: Rozmowa, 1.03.2027, 04:30",
    ],
  ] as const)(
    "say in %s the kind and the day of the entry",
    (locale, change, remove) => {
      openHistory({ locale, timezone: "Europe/Warsaw" });

      const [first, second] = within(rowOf("Asked for a quote")).getAllByRole(
        "button",
      );

      expect(first).toHaveAccessibleName(change);
      expect(second).toHaveAccessibleName(remove);
    },
  );
});

describe("deleting an entry", () => {
  it("asks first, then sends the id and the version and refreshes", async () => {
    const user = openHistory({
      page: onePage(ENTRY, SECOND),
      afterRefresh: onePage(SECOND),
    });

    await openEntry(user, "Asked for a quote", /^Delete/);
    expect(await findQuestion(DELETE_QUESTION)).toHaveAccessibleDescription(
      "It disappears from the history of the company and of the person. This cannot be undone.",
    );
    expect(commands.deleteEntry).not.toHaveBeenCalled();
    await answerQuestion(DELETE_QUESTION, "Delete");

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(commands.deleteEntry.mock.calls).toEqual([
      [
        {
          id: "0190a000-0000-7000-8000-0000000000f1",
          version: "2027-03-01T09:00:00.000Z",
        },
      ],
    ]);
    expect(toast.success.mock.calls).toEqual([["Entry deleted"]]);
    expect(screen.queryByText("Asked for a quote")).toBeNull();
  });

  it("sends nothing after a cancel", async () => {
    const user = openHistory();

    await openEntry(user, "Asked for a quote", /^Delete/);
    await answerQuestion(DELETE_QUESTION, "Cancel");

    expect(commands.deleteEntry).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("tells about a refusal and keeps the entry", async () => {
    commands.deleteEntry.mockResolvedValue({
      success: false,
      code: "core.denied",
      error: "You do not have permission",
    });
    const user = openHistory();

    await openEntry(user, "Asked for a quote", /^Delete/);
    await answerQuestion(DELETE_QUESTION, "Delete");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([["You do not have permission"]]),
    );
    expect(screen.getByText("Asked for a quote")).toBeVisible();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("tells in the card when somebody else was first, and loads the current one", async () => {
    commands.deleteEntry.mockResolvedValueOnce(STALE);
    const user = openHistory({
      afterRefresh: onePage({
        ...ENTRY,
        version: "2027-03-01T10:00:00.999Z",
        text: "Second entry",
      }),
    });
    expect(screen.queryByRole("alert")).toBeNull();
    await openEntry(user, "Asked for a quote", /^Delete/);
    await answerQuestion(DELETE_QUESTION, "Delete");

    const notice = await history().findByRole("alert");
    expect(notice).toHaveTextContent(
      "Somebody saved this record first. Your changes are not saved.",
    );
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();

    await user.click(
      within(notice).getByRole("button", { name: "Load the current version" }),
    );

    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(commands.deleteEntry).toHaveBeenCalledTimes(1);

    await openEntry(user, "Second entry", /^Delete/);
    await answerQuestion(DELETE_QUESTION, "Delete");
    await waitFor(() => expect(commands.deleteEntry).toHaveBeenCalledTimes(2));
    expect(commands.deleteEntry.mock.calls[1]?.[0]).toEqual({
      id: "0190a000-0000-7000-8000-0000000000f1",
      version: "2027-03-01T10:00:00.999Z",
    });
  });

  it("is sent once until the answer", async () => {
    const answer = answerLater(commands.deleteEntry);
    const user = openHistory({ page: onePage(ENTRY, SECOND) });

    await openEntry(user, "Asked for a quote", /^Delete/);
    await answerQuestion(DELETE_QUESTION, "Delete");
    await openEntry(user, "Second entry", /^Delete/);

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(commands.deleteEntry).toHaveBeenCalledTimes(1);

    await answer({ success: true });
  });

  it("waits for the confirmation in service mode", async () => {
    const user = openHistory({ serviceMode: true });

    await openEntry(user, "Asked for a quote", /^Delete/);
    await answerQuestion(DELETE_QUESTION, "Delete");
    await answerQuestion("Service mode", "Cancel");
    expect(commands.deleteEntry).not.toHaveBeenCalled();

    await openEntry(user, "Asked for a quote", /^Delete/);
    await answerQuestion(DELETE_QUESTION, "Delete");
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.deleteEntry).toHaveBeenCalledTimes(1));
    expect(commands.deleteEntry.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });

  it("moves the focus to the next entry", async () => {
    const user = openHistory({
      page: onePage(ENTRY, SECOND),
      afterRefresh: onePage(SECOND),
    });

    await openEntry(user, "Asked for a quote", /^Delete/);
    await answerQuestion(DELETE_QUESTION, "Delete");

    await waitFor(() =>
      expect(
        within(rowOf("Second entry")).getByRole("button", { name: /^Delete/ }),
      ).toHaveFocus(),
    );
    expect(button("Add an entry")).toBeVisible();
  });
});
