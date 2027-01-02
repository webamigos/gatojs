import { screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./contacts-ui-fixture")).toast,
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

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import {
  ABOUT_PERSON,
  CANCEL_LATE,
  CHANGE_LATE,
  DONE_LATE,
  findDoneDialog,
  LATE,
  LATER,
  NOW,
  openFollowUps,
  STALE,
} from "./follow-ups-fixture";
import {
  answerLater,
  button,
  commands,
  prepareBrowser,
  refresh,
  resetContactsUi,
  toast,
} from "./contacts-ui-fixture";

const QUESTION = "Cancel this follow-up?";
const CANCEL_LATER = "Cancel the follow-up: Mar 10, 2027";
const CANCEL_NOW = "Cancel the follow-up: Mar 1, 2027, No answer";

const card = (name = "Follow-ups") =>
  within(screen.getByRole("region", { name }));
const rows = (name?: string) => card(name).getAllByRole("listitem");
const buttonNames = () =>
  screen
    .queryAllByRole("button")
    .map(
      (element) => element.getAttribute("aria-label") ?? element.textContent,
    );

beforeAll(prepareBrowser);

beforeEach(resetContactsUi);

describe("the open follow-ups", () => {
  it("are shown in the order of the server with the day, the reason and the person who does it", () => {
    openFollowUps({ followUps: [LATE, NOW, LATER] });

    const [late, now, later] = rows();
    expect(rows()).toHaveLength(3);
    expect(late).toHaveTextContent("Feb 26, 2027");
    expect(late).toHaveTextContent("Quote sent");
    expect(late).toHaveTextContent("Marta Nowak");
    expect(now).toHaveTextContent("Mar 1, 2027");
    expect(now).toHaveTextContent("No answer");
    expect(later).toHaveTextContent("Mar 10, 2027");
    expect(later).toHaveTextContent("Jan Kowalski");
  });

  it.each([
    ["en", "Follow-ups", "Overdue", "Today", "No one assigned"],
    ["pl", "Powroty", "Zaległy", "Dzisiaj", "Nikt nie jest przypisany"],
  ] as const)(
    "say in %s which are overdue, which are for today and which nobody does",
    (locale, title, overdue, today, nobody) => {
      openFollowUps({ locale, followUps: [LATE, NOW, LATER] });

      const [late, now, later] = rows(title).map((row) => within(row));
      expect(late?.getByText(overdue)).toBeVisible();
      expect(late?.queryByText(today)).toBeNull();
      expect(late?.queryByText(nobody)).toBeNull();
      expect(now?.getByText(today)).toBeVisible();
      expect(now?.queryByText(overdue)).toBeNull();
      expect(now?.getByText(nobody)).toBeVisible();
      expect(later?.queryByText(overdue)).toBeNull();
      expect(later?.queryByText(today)).toBeNull();
    },
  );

  it("take the state from the server and not from the clock of the browser", () => {
    openFollowUps({ followUps: [{ ...LATE, dueOn: "2099-01-01" }] });

    expect(card().getByText("Overdue")).toBeVisible();
  });

  it("show the day in the language of the page", () => {
    openFollowUps({ locale: "pl" });

    expect(rows("Powroty")[0]).toHaveTextContent("26 lut 2027");
  });

  it("keep the day in a time zone far behind", () => {
    openFollowUps({ timezone: "America/Los_Angeles" });

    expect(rows()[0]).toHaveTextContent("Feb 26, 2027");
  });

  it("link to the person on the page of a company", () => {
    openFollowUps({ followUps: [LATE, NOW] });

    expect(
      card()
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      [
        "Anna Zielińska",
        "/contacts/people/0190a000-0000-7000-8000-0000000000e1",
      ],
    ]);
  });

  it("link to the company on the page of a person", () => {
    openFollowUps({ about: ABOUT_PERSON });

    expect(
      card()
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      [
        "Northwind Traders",
        "/contacts/companies/0190a000-0000-7000-8000-000000000001",
      ],
    ]);
  });

  it("show a note that looks like HTML as typed, with its line breaks", () => {
    openFollowUps({
      followUps: [{ ...LATE, note: "<b>x</b>\nsecond line" }],
    });

    const note = screen.getByText(/<b>x<\/b>/);
    expect(note.textContent).toBe("<b>x</b>\nsecond line");
    expect(note).toHaveClass("whitespace-pre-line");
    expect(note.querySelector("b")).toBeNull();
  });
});

describe("no open follow-ups", () => {
  it.each([
    ["en", "Follow-ups", "Nothing planned."],
    ["pl", "Powroty", "Nic nie zaplanowano."],
  ] as const)("are told in %s", (locale, title, text) => {
    openFollowUps({ locale, followUps: [] });

    expect(card(title).getByText(text)).toBeVisible();
    expect(screen.queryByRole("listitem")).toBeNull();
  });

  it("are not told next to a follow-up", () => {
    openFollowUps();

    expect(screen.queryByText("Nothing planned.")).toBeNull();
  });
});

describe("the buttons of the follow-ups", () => {
  it("say what they do and with which follow-up", () => {
    openFollowUps({ followUps: [LATE, LATER] });

    expect(buttonNames()).toEqual([
      "Add a follow-up",
      DONE_LATE,
      CHANGE_LATE,
      CANCEL_LATE,
      "Done: Mar 10, 2027",
      "Change: Mar 10, 2027",
      CANCEL_LATER,
    ]);
  });

  it("say it in Polish", () => {
    openFollowUps({ locale: "pl" });

    expect(buttonNames()).toEqual([
      "Dodaj powrót",
      "Zrobione: 26 lut 2027, Quote sent",
      "Zmień: 26 lut 2027, Quote sent",
      "Odwołaj powrót: 26 lut 2027, Quote sent",
    ]);
  });

  it("are not there for a person who may only read", () => {
    openFollowUps({ choices: null, followUps: [LATE, NOW] });

    expect(rows()).toHaveLength(2);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("are not there for a person who may only read an empty list", () => {
    openFollowUps({ choices: null, followUps: [] });

    expect(card().getByText("Nothing planned.")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("the link to the reasons", () => {
  it.each([
    ["en", "Change the list of reasons"],
    ["pl", "Zmień listę powodów"],
  ] as const)(
    "is there in %s for a person who manages them",
    (locale, name) => {
      openFollowUps({ locale, canManage: true, followUps: [] });

      expect(screen.getByRole("link", { name })).toHaveAttribute(
        "href",
        "/contacts/follow-up-reasons",
      );
    },
  );

  it("stays for a manager who may only read an archived record", () => {
    openFollowUps({ canManage: true, choices: null });

    expect(
      screen.getByRole("link", { name: "Change the list of reasons" }),
    ).toHaveAttribute("href", "/contacts/follow-up-reasons");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("is not there for other people", () => {
    openFollowUps({ canManage: false, followUps: [] });

    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("cancelling a follow-up", () => {
  it("asks first, then closes it as cancelled and loads the page again", async () => {
    const { user } = openFollowUps({
      followUps: [LATE, LATER],
      afterRefresh: [LATER],
    });

    await user.click(button(CANCEL_LATE));
    expect(await findQuestion(QUESTION)).toHaveAccessibleDescription(
      "It disappears from the list. Nothing is added to the history of contact.",
    );
    expect(commands.closeFollowUp).not.toHaveBeenCalled();
    await answerQuestion(QUESTION, "Cancel the follow-up");

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(commands.closeFollowUp).toHaveBeenCalledTimes(1);
    expect(commands.closeFollowUp.mock.calls[0]?.[0]).toStrictEqual({
      id: "0190a000-0000-7000-8000-0000000001f1",
      version: "2027-02-20T09:00:00.111Z",
      outcome: "cancelled",
    });
    expect(toast.success.mock.calls).toEqual([["Follow-up cancelled"]]);
    expect(screen.queryByText("Feb 26, 2027")).toBeNull();
  });

  it("sends the follow-up of the pressed button", async () => {
    const { user } = openFollowUps({ followUps: [LATE, NOW, LATER] });

    await user.click(button(CANCEL_NOW));
    await answerQuestion(QUESTION, "Cancel the follow-up");

    await waitFor(() => expect(commands.closeFollowUp).toHaveBeenCalled());
    expect(commands.closeFollowUp.mock.calls[0]?.[0]).toMatchObject({
      id: "0190a000-0000-7000-8000-0000000001f2",
      version: "2027-02-20T09:00:00.222Z",
    });
  });

  it("sends nothing when the question is refused", async () => {
    const { user } = openFollowUps();

    await user.click(button(CANCEL_LATE));
    await answerQuestion(QUESTION, "Cancel");

    expect(commands.closeFollowUp).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(button(CANCEL_LATE)).toHaveFocus());
  });

  it("tells about a refusal and keeps the follow-up", async () => {
    commands.closeFollowUp.mockResolvedValue({
      success: false,
      code: "contacts.follow-up-closed",
      error: "This follow-up is already closed.",
    });
    const { user } = openFollowUps();

    await user.click(button(CANCEL_LATE));
    await answerQuestion(QUESTION, "Cancel the follow-up");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["This follow-up is already closed."],
      ]),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(button(CANCEL_LATE)).toBeVisible();
  });

  it("tells in the card when somebody else was first, and loads the current one", async () => {
    commands.closeFollowUp.mockResolvedValueOnce(STALE);
    const { user } = openFollowUps({
      afterRefresh: [{ ...LATE, version: "2027-03-01T08:00:00.999Z" }],
    });
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(button(CANCEL_LATE));
    await answerQuestion(QUESTION, "Cancel the follow-up");

    const notice = await card().findByRole("alert");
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
    expect(commands.closeFollowUp).toHaveBeenCalledTimes(1);

    await user.click(button(CANCEL_LATE));
    await answerQuestion(QUESTION, "Cancel the follow-up");
    await waitFor(() =>
      expect(commands.closeFollowUp).toHaveBeenCalledTimes(2),
    );
    expect(commands.closeFollowUp.mock.calls[1]?.[0]).toMatchObject({
      version: "2027-03-01T08:00:00.999Z",
    });
  });

  it("is sent once, and no other one is cancelled until the answer", async () => {
    const answer = answerLater(commands.closeFollowUp);
    const { user } = openFollowUps({ followUps: [LATE, NOW] });
    await user.click(button(CANCEL_LATE));
    await answerQuestion(QUESTION, "Cancel the follow-up");
    await waitFor(() =>
      expect(commands.closeFollowUp).toHaveBeenCalledTimes(1),
    );

    await user.click(button(CANCEL_LATE));
    await user.click(button(CANCEL_NOW));

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(commands.closeFollowUp).toHaveBeenCalledTimes(1);
    await answer({ success: true });
  });

  it("waits for the confirmation in service mode", async () => {
    const { user } = openFollowUps({ serviceMode: true });

    await user.click(button(CANCEL_LATE));
    await answerQuestion(QUESTION, "Cancel the follow-up");
    await answerQuestion("Service mode", "Cancel");
    expect(commands.closeFollowUp).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();

    await user.click(button(CANCEL_LATE));
    await answerQuestion(QUESTION, "Cancel the follow-up");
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

describe("the focus after a follow-up leaves the list", () => {
  it.each([
    [
      "the next one",
      CANCEL_NOW,
      [LATE, NOW, LATER],
      [LATE, LATER],
      CANCEL_LATER,
    ],
    [
      "the previous one after the last",
      CANCEL_NOW,
      [LATE, NOW],
      [LATE],
      CANCEL_LATE,
    ],
  ])(
    "goes to %s when it is cancelled",
    async (_, pressed, followUps, afterRefresh, focused) => {
      const { user } = openFollowUps({ followUps, afterRefresh });

      await user.click(button(pressed));
      await answerQuestion(QUESTION, "Cancel the follow-up");

      await waitFor(() => expect(button(focused)).toHaveFocus());
      expect(screen.queryByRole("button", { name: pressed })).toBeNull();
    },
  );

  it("goes to the empty list after the only one is cancelled", async () => {
    const { user } = openFollowUps({ afterRefresh: [] });

    await user.click(button(CANCEL_LATE));
    await answerQuestion(QUESTION, "Cancel the follow-up");

    await screen.findByText("Nothing planned.");
    await waitFor(() => expect(document.body).not.toHaveFocus());
    expect(document.activeElement).toHaveTextContent("Nothing planned.");
  });

  it("goes to the next one when it is done", async () => {
    const { user, answerRefreshLater } = openFollowUps({
      followUps: [LATE, NOW, LATER],
      afterRefresh: [LATE, LATER],
    });
    const load = answerRefreshLater();
    await user.click(button("Done: Mar 1, 2027, No answer"));
    await user.click((await findDoneDialog()).save);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.body).not.toHaveFocus());

    load();

    await waitFor(() => expect(button("Done: Mar 10, 2027")).toHaveFocus());
  });
});
