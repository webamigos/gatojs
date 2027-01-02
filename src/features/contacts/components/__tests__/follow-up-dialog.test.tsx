import { screen, waitFor, within } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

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

// WHY: the library copies the methods of Date when it loads, and a fake Date has none to copy.
import "react-day-picker";
import { answerQuestion } from "@/test/confirm-dialog";
import {
  ABOUT_PERSON,
  CHANGE_LATE,
  clearChoice,
  LATE,
  LATER,
  NOW,
  openFollowUps,
  openNewFollowUp,
  openSavedFollowUp,
  pasteInto,
  pick,
  retype,
  STALE,
} from "./follow-ups-fixture";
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

const WRONG_DAY = "Enter a day from today to five years ahead";
const WRONG_NOTE = "Enter a note of up to 500 characters";

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2027-03-01T09:30:20.500Z"),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the dialog of a new follow-up", () => {
  it("starts empty, for the person who adds it", async () => {
    const { day, reason, note, assignee } = await openNewFollowUp();

    expect(day).toHaveValue("");
    expect(reason).toHaveValue("");
    expect(note).toHaveValue("");
    expect(assignee).toHaveValue("Marta Nowak");
  });

  it("sends the company, the day, the reason, the note and the person", async () => {
    const { user, day, reason, note, assignee, save } = await openNewFollowUp();
    await user.type(day, "3/10/2027");
    await pick(user, reason, "Quote sent");
    await user.type(note, "Ask about{Enter}the budget");
    await pick(user, assignee, "Jan Kowalski");

    await user.click(save);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.addFollowUp).toHaveBeenCalledTimes(1);
    expect(commands.addFollowUp.mock.calls[0]?.[0]).toStrictEqual({
      companyId: "0190a000-0000-7000-8000-000000000001",
      personId: null,
      dueOn: "2027-03-10",
      reasonId: "0190a000-0000-7000-8000-0000000000a1",
      note: "Ask about\nthe budget",
      assigneeId: "0190a000-0000-7000-8000-0000000000b2",
    });
    expect(commands.updateFollowUp).not.toHaveBeenCalled();
    expect(toast.success.mock.calls).toEqual([["Follow-up saved"]]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("sends only this person on the page of a person, with nothing but a day", async () => {
    const { user, day, save } = await openNewFollowUp({ about: ABOUT_PERSON });
    await user.type(day, "3/10/2027");

    await user.click(save);

    await waitFor(() => expect(commands.addFollowUp).toHaveBeenCalledTimes(1));
    expect(commands.addFollowUp.mock.calls[0]?.[0]).toStrictEqual({
      companyId: null,
      personId: "0190a000-0000-7000-8000-0000000000e1",
      dueOn: "2027-03-10",
      reasonId: null,
      note: expect.toBeOneOf([null, ""]),
      assigneeId: "0190a000-0000-7000-8000-0000000000b1",
    });
  });

  it("is for nobody when the person who adds it is not among the people", async () => {
    const { user, day, assignee, save } = await openNewFollowUp({
      choices: { ...CHOICES, userId: "0190a000-0000-7000-8000-0000000000b9" },
    });
    expect(assignee).toHaveValue("");
    await user.type(day, "3/10/2027");

    await user.click(save);

    await waitFor(() => expect(commands.addFollowUp).toHaveBeenCalledTimes(1));
    expect(commands.addFollowUp.mock.calls[0]?.[0]).toMatchObject({
      dueOn: "2027-03-10",
      assigneeId: null,
    });
  });

  it("sends nobody when the person is cleared", async () => {
    const { user, day, assignee, save } = await openNewFollowUp();
    await user.type(day, "3/10/2027");
    await clearChoice(user, assignee);

    await user.click(save);

    await waitFor(() => expect(commands.addFollowUp).toHaveBeenCalledTimes(1));
    expect(commands.addFollowUp.mock.calls[0]?.[0]).toMatchObject({
      assigneeId: null,
    });
  });
});

describe("the day of a new follow-up", () => {
  it.each([
    ["missing", ""],
    ["yesterday", "2/28/2027"],
    ["one day after five years", "3/2/2032"],
    ["not in the calendar", "2030-02-31"],
    ["not a day", "soon"],
  ])("is not sent when it is %s", async (_, typed) => {
    const { user, day, note, save } = await openNewFollowUp();
    await retype(user, day, typed);

    await user.click(save);

    await waitFor(() => expect(day).toHaveAccessibleDescription(WRONG_DAY));
    expect(day).toHaveAttribute("aria-invalid", "true");
    expect(day).toHaveFocus();
    expect(note).not.toHaveAttribute("aria-invalid", "true");
    expect(commands.addFollowUp).not.toHaveBeenCalled();
  });

  it.each([
    ["today", "3/1/2027", "2027-03-01"],
    ["five years ahead", "3/1/2032", "2032-03-01"],
  ])("may be %s", async (_, typed, dueOn) => {
    const { user, day, save } = await openNewFollowUp();
    await user.type(day, typed);

    await user.click(save);

    await waitFor(() => expect(commands.addFollowUp).toHaveBeenCalledTimes(1));
    expect(commands.addFollowUp.mock.calls[0]?.[0]).toMatchObject({ dueOn });
  });

  it.each([
    ["Europe/Warsaw", "3/1/2027", 0],
    ["Europe/Warsaw", "3/2/2032", 1],
    ["America/New_York", "3/1/2027", 1],
    ["America/New_York", "3/2/2032", 0],
  ])(
    "follows the time zone of the organization: %s, %s",
    async (timezone, typed, count) => {
      vi.setSystemTime(new Date("2027-03-01T23:30:00.000Z"));
      const { user, day, save } = await openNewFollowUp({ timezone });
      await user.type(day, typed);

      await user.click(save);

      await waitFor(() =>
        expect([
          commands.addFollowUp.mock.calls.length,
          screen.queryAllByText(WRONG_DAY).length,
        ]).toEqual([count, 1 - count]),
      );
    },
  );

  it("says so in Polish", async () => {
    const { user } = openFollowUps({ locale: "pl", followUps: [] });
    await user.click(button("Dodaj powrót"));
    const dialog = within(
      await screen.findByRole("dialog", { name: "Nowy powrót" }),
    );

    await user.click(dialog.getByRole("button", { name: "Zapisz" }));

    expect(
      await dialog.findByText("Podaj dzień od dzisiaj do pięciu lat naprzód"),
    ).toBeVisible();
    expect(commands.addFollowUp).not.toHaveBeenCalled();
  });

  it("is sent after it is corrected", async () => {
    const { user, day, save } = await openNewFollowUp();
    await user.click(save);
    await screen.findByText(WRONG_DAY);

    await user.type(day, "3/10/2027");
    await user.click(save);

    await waitFor(() => expect(commands.addFollowUp).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(WRONG_DAY)).toBeNull();
  });
});

describe("the note of a follow-up", () => {
  it("is not sent with more than 500 characters", async () => {
    const { user, day, note, save } = await openNewFollowUp();
    await user.type(day, "3/10/2027");
    await pasteInto(user, note, "x".repeat(501));

    await user.click(save);

    await waitFor(() => expect(note).toHaveAccessibleDescription(WRONG_NOTE));
    expect(note).toHaveAttribute("aria-invalid", "true");
    expect(note).toHaveFocus();
    expect(day).not.toHaveAttribute("aria-invalid", "true");
    expect(commands.addFollowUp).not.toHaveBeenCalled();
  });

  it("may have 500 characters", async () => {
    const { user, day, note, save } = await openNewFollowUp();
    await user.type(day, "3/10/2027");
    await pasteInto(user, note, "x".repeat(500));

    await user.click(save);

    await waitFor(() => expect(commands.addFollowUp).toHaveBeenCalledTimes(1));
    expect(commands.addFollowUp.mock.calls[0]?.[0]).toMatchObject({
      note: "x".repeat(500),
    });
  });
});

describe("the dialog of a saved follow-up", () => {
  it("shows the saved values", async () => {
    const { day, reason, note, assignee } = await openSavedFollowUp();

    expect(day).toHaveValue("02/26/2027");
    expect(reason).toHaveValue("Quote sent");
    expect(note).toHaveValue("Ask about the budget");
    expect(assignee).toHaveValue("Marta Nowak");
  });

  it("shows nobody and no note as empty fields", async () => {
    const { reason, note, assignee } = await openSavedFollowUp({
      followUps: [{ ...NOW, reason: null }],
    });

    expect(reason).toHaveValue("");
    expect(note).toHaveValue("");
    expect(assignee).toHaveValue("");
  });

  it("sends the id, the version and all the fields, with a past day left alone", async () => {
    const { user, note, save } = await openSavedFollowUp();
    await retype(user, note, "Call in the morning");

    await user.click(save);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.updateFollowUp).toHaveBeenCalledTimes(1);
    expect(commands.updateFollowUp.mock.calls[0]?.[0]).toStrictEqual({
      id: "0190a000-0000-7000-8000-0000000001f1",
      version: "2027-02-20T09:00:00.111Z",
      dueOn: "2027-02-26",
      reasonId: "0190a000-0000-7000-8000-0000000000a1",
      note: "Call in the morning",
      assigneeId: "0190a000-0000-7000-8000-0000000000b1",
    });
    expect(commands.addFollowUp).not.toHaveBeenCalled();
    expect(toast.success.mock.calls).toEqual([["Follow-up saved"]]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("sends every changed field", async () => {
    const { user, day, reason, assignee, save } = await openSavedFollowUp({
      followUps: [LATER],
    });
    await retype(user, day, "3/12/2027");
    await pick(user, reason, "No answer");
    await pick(user, assignee, "Marta Nowak");

    await user.click(save);

    await waitFor(() =>
      expect(commands.updateFollowUp).toHaveBeenCalledTimes(1),
    );
    expect(commands.updateFollowUp.mock.calls[0]?.[0]).toStrictEqual({
      id: "0190a000-0000-7000-8000-0000000001f3",
      version: "2027-02-20T09:00:00.333Z",
      dueOn: "2027-03-12",
      reasonId: "0190a000-0000-7000-8000-0000000000a2",
      note: expect.toBeOneOf([null, ""]),
      assigneeId: "0190a000-0000-7000-8000-0000000000b1",
    });
  });

  it("sends a cleared reason and a cleared person as none", async () => {
    const { user, reason, assignee, save } = await openSavedFollowUp();
    await clearChoice(user, reason);
    await clearChoice(user, assignee);

    await user.click(save);

    await waitFor(() =>
      expect(commands.updateFollowUp).toHaveBeenCalledTimes(1),
    );
    expect(commands.updateFollowUp.mock.calls[0]?.[0]).toMatchObject({
      reasonId: null,
      assigneeId: null,
    });
  });

  it.each([
    ["another past day", "2/27/2027"],
    ["no day", ""],
  ])("does not send %s", async (_, typed) => {
    const { user, day, save } = await openSavedFollowUp();
    await retype(user, day, typed);

    await user.click(save);

    await waitFor(() => expect(day).toHaveAccessibleDescription(WRONG_DAY));
    expect(day).toHaveFocus();
    expect(commands.updateFollowUp).not.toHaveBeenCalled();
  });

  it("does not send a note of 501 characters", async () => {
    const { user, note, save } = await openSavedFollowUp();
    await user.clear(note);
    await pasteInto(user, note, "x".repeat(501));

    await user.click(save);

    await waitFor(() => expect(note).toHaveAccessibleDescription(WRONG_NOTE));
    expect(commands.updateFollowUp).not.toHaveBeenCalled();
  });

  it("keeps a reason and a person who are no longer among the choices", async () => {
    const { user, reason, assignee, save } = await openSavedFollowUp({
      choices: {
        ...CHOICES,
        reasons: [],
        people: [
          {
            value: "0190a000-0000-7000-8000-0000000000b2",
            label: "Jan Kowalski",
          },
        ],
      },
    });
    expect(reason).toHaveValue("Quote sent");
    expect(assignee).toHaveValue("Marta Nowak");

    await user.click(save);

    await waitFor(() =>
      expect(commands.updateFollowUp).toHaveBeenCalledTimes(1),
    );
    expect(commands.updateFollowUp.mock.calls[0]?.[0]).toMatchObject({
      reasonId: "0190a000-0000-7000-8000-0000000000a1",
      assigneeId: "0190a000-0000-7000-8000-0000000000b1",
    });
  });
});

describe("a follow-up that somebody else saved first", () => {
  it("shows a notice and what was typed, and loads the current one", async () => {
    commands.updateFollowUp.mockResolvedValueOnce(STALE);
    const { user, note, save } = await openSavedFollowUp({
      afterRefresh: [
        {
          ...LATE,
          version: "2027-03-01T08:00:00.999Z",
          note: "Note of Olga",
        },
      ],
    });
    await retype(user, note, "Mine");
    await user.click(save);

    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent(
      "Somebody saved this record first. Your changes are not saved.",
    );
    expect(note).toHaveValue("Mine");
    expect(toast.error).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();

    await user.click(
      within(notice).getByRole("button", { name: "Load the current version" }),
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(commands.updateFollowUp).toHaveBeenCalledTimes(1);

    await user.click(button(CHANGE_LATE));
    expect(await screen.findByRole("textbox", { name: /^Note/ })).toHaveValue(
      "Note of Olga",
    );
    await user.click(button("Save"));
    await waitFor(() =>
      expect(commands.updateFollowUp).toHaveBeenCalledTimes(2),
    );
    expect(commands.updateFollowUp.mock.calls[1]?.[0]).toMatchObject({
      version: "2027-03-01T08:00:00.999Z",
    });
  });
});

describe("sending a follow-up", () => {
  it("keeps the dialog and the values after a refusal", async () => {
    commands.addFollowUp.mockResolvedValue({
      success: false,
      code: "contacts.assignee-not-member",
      error: "This person is no longer in the organization.",
    });
    const { user, day, note, save } = await openNewFollowUp();
    await user.type(day, "3/10/2027");
    await user.type(note, "Call");

    await user.click(save);

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["This person is no longer in the organization."],
      ]),
    );
    expect(note).toBeInTheDocument();
    expect(note).toHaveValue("Call");
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("happens once, and the dialog waits for the answer", async () => {
    const answer = answerLater(commands.addFollowUp);
    const { user, day, note, save } = await openNewFollowUp();
    await user.type(day, "3/10/2027");

    await user.dblClick(save);
    await user.keyboard("{Escape}");

    expect(commands.addFollowUp).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(day).toHaveAttribute("readonly");
    expect(note).toHaveAttribute("readonly");

    await answer({ success: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("does not happen after a cancel, and the focus goes back", async () => {
    const { user, dialog, note } = await openSavedFollowUp();
    await user.type(note, "x");

    await user.click(dialog.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(button(CHANGE_LATE)).toHaveFocus());
    expect(commands.updateFollowUp).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("waits for the confirmation in service mode when a follow-up is new", async () => {
    const { user, day, save } = await openNewFollowUp({ serviceMode: true });
    await user.type(day, "3/10/2027");
    await user.click(save);
    await answerQuestion("Service mode", "Cancel");
    expect(commands.addFollowUp).not.toHaveBeenCalled();

    await user.click(save);
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.addFollowUp).toHaveBeenCalledTimes(1));
    expect(commands.addFollowUp.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });

  it("carries the confirmation of service mode when a follow-up is changed", async () => {
    const { user, save } = await openSavedFollowUp({ serviceMode: true });
    await user.click(save);
    await answerQuestion("Service mode", "Change");

    await waitFor(() =>
      expect(commands.updateFollowUp).toHaveBeenCalledTimes(1),
    );
    expect(commands.updateFollowUp.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});
