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
  DONE_LATE,
  LATE,
  openDone,
  openFollowUps,
  pasteInto,
  pick,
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

const WRONG_DAY = "Enter a day from today to five years ahead";
const WRONG_NOTE = "Enter a note of up to 500 characters";
const WRONG_TEXT = "Enter a text of up to 5000 characters";

const ONLY_DONE = {
  id: "0190a000-0000-7000-8000-0000000001f1",
  version: "2027-02-20T09:00:00.111Z",
  outcome: "done",
};

async function sentInput() {
  await waitFor(() => expect(commands.closeFollowUp).toHaveBeenCalledTimes(1));
  return commands.closeFollowUp.mock.calls[0]?.[0];
}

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

describe("the dialog of a follow-up that is done", () => {
  it("starts with an empty call, with nothing required", async () => {
    const { kind, text, day, note } = await openDone();

    expect(screen.getByRole("dialog")).toHaveAccessibleDescription(
      "You can leave everything empty. What you write goes to the history of contact.",
    );
    expect(kind).toHaveTextContent("Call");
    expect(text).toHaveValue("");
    expect(day).toHaveValue("");
    expect(note).toHaveValue("");
    for (const field of [text, day, note]) {
      expect(field).not.toBeRequired();
    }
    expect(commands.closeFollowUp).not.toHaveBeenCalled();
  });

  it("only closes the follow-up when nothing is typed", async () => {
    const { user, save } = await openDone({ afterRefresh: [] });

    await user.click(save);

    expect(await sentInput()).toStrictEqual(ONLY_DONE);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(toast.success.mock.calls).toEqual([["Follow-up done"]]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Nothing planned.")).toBeVisible();
  });

  it("is in Polish on a Polish page", async () => {
    const { user } = openFollowUps({ locale: "pl" });
    await user.click(button("Zrobione: 26 lut 2027, Quote sent"));

    const dialog = within(
      await screen.findByRole("dialog", { name: "Co się wydarzyło?" }),
    );
    expect(dialog.getByRole("combobox", { name: /^Rodzaj/ })).toHaveTextContent(
      "Rozmowa",
    );
    expect(
      dialog.getByRole("textbox", { name: /^Wróć ponownie dnia/ }),
    ).toHaveValue("");
  });
});

describe("what happened", () => {
  it("is sent as a call", async () => {
    const { user, text, save } = await openDone();
    await user.type(text, "Wants a discount{Enter}of 5%");

    await user.click(save);

    expect(await sentInput()).toStrictEqual({
      ...ONLY_DONE,
      entry: { kind: "call", text: "Wants a discount\nof 5%" },
    });
  });

  it("is sent with the chosen kind", async () => {
    const { user, kind, text, save } = await openDone();
    await pick(user, kind, "Meeting");
    await user.type(text, "Signed");

    await user.click(save);

    expect(await sentInput()).toStrictEqual({
      ...ONLY_DONE,
      entry: { kind: "meeting", text: "Signed" },
    });
  });

  it("is no entry when only the kind is chosen and the text is blank", async () => {
    const { user, kind, text, save } = await openDone();
    await pick(user, kind, "Meeting");
    await pasteInto(user, text, "  \n ");

    await user.click(save);

    expect(await sentInput()).toStrictEqual(ONLY_DONE);
  });

  it("is not sent with more than 5000 characters", async () => {
    const { user, text, day, save } = await openDone();
    await pasteInto(user, text, "x".repeat(5001));

    await user.click(save);

    await waitFor(() => expect(text).toHaveAccessibleDescription(WRONG_TEXT));
    expect(text).toHaveAttribute("aria-invalid", "true");
    expect(text).toHaveFocus();
    expect(day).not.toHaveAttribute("aria-invalid", "true");
    expect(commands.closeFollowUp).not.toHaveBeenCalled();
  });

  it("may have 5000 characters", async () => {
    const { user, text, save } = await openDone();
    await pasteInto(user, text, "x".repeat(5000));

    await user.click(save);

    expect(await sentInput()).toMatchObject({
      entry: { text: "x".repeat(5000) },
    });
  });
});

describe("the next follow-up", () => {
  it("is sent with its day and note, without an entry", async () => {
    const { user, day, note, save } = await openDone();
    await user.type(day, "3/10/2027");
    await user.type(note, "Ask again");

    await user.click(save);

    expect(await sentInput()).toStrictEqual({
      ...ONLY_DONE,
      next: { dueOn: "2027-03-10", note: "Ask again" },
    });
  });

  it("is sent together with what happened", async () => {
    const { user, text, day, save } = await openDone();
    await user.type(text, "Thinks about it");
    await user.type(day, "3/10/2027");

    await user.click(save);

    expect(await sentInput()).toStrictEqual({
      ...ONLY_DONE,
      entry: { kind: "call", text: "Thinks about it" },
      next: { dueOn: "2027-03-10", note: expect.toBeOneOf([null, ""]) },
    });
  });

  it("needs a day when it has a note", async () => {
    const { user, text, day, note, save } = await openDone();
    await user.type(text, "Thinks about it");
    await user.type(note, "Ask again");

    await user.click(save);

    await waitFor(() => expect(day).toHaveAccessibleDescription(WRONG_DAY));
    expect(day).toHaveFocus();
    expect(note).not.toHaveAttribute("aria-invalid", "true");
    expect(text).toHaveValue("Thinks about it");
    expect(commands.closeFollowUp).not.toHaveBeenCalled();
  });

  it.each([
    ["the saved past day", "2/26/2027"],
    ["yesterday", "2/28/2027"],
    ["one day after five years", "3/2/2032"],
    ["a day that is not in the calendar", "2030-02-31"],
  ])("is not sent for %s", async (_, typed) => {
    const { user, day, save } = await openDone();
    await user.type(day, typed);

    await user.click(save);

    await waitFor(() => expect(day).toHaveAccessibleDescription(WRONG_DAY));
    expect(day).toHaveAttribute("aria-invalid", "true");
    expect(commands.closeFollowUp).not.toHaveBeenCalled();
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
      const { user, day, save } = await openDone({ timezone });
      await user.type(day, typed);

      await user.click(save);

      await waitFor(() =>
        expect([
          commands.closeFollowUp.mock.calls.length,
          screen.queryAllByText(WRONG_DAY).length,
        ]).toEqual([count, 1 - count]),
      );
    },
  );

  it("is not sent with a note of 501 characters", async () => {
    const { user, day, note, save } = await openDone();
    await user.type(day, "3/10/2027");
    await pasteInto(user, note, "x".repeat(501));

    await user.click(save);

    await waitFor(() => expect(note).toHaveAccessibleDescription(WRONG_NOTE));
    expect(note).toHaveFocus();
    expect(day).not.toHaveAttribute("aria-invalid", "true");
    expect(commands.closeFollowUp).not.toHaveBeenCalled();
  });
});

describe("sending a follow-up that is done", () => {
  it("shows a notice when somebody else was first, and loads the current one", async () => {
    commands.closeFollowUp.mockResolvedValueOnce(STALE);
    const { user, text, save } = await openDone({
      afterRefresh: [{ ...LATE, version: "2027-03-01T08:00:00.999Z" }],
    });
    await user.type(text, "Called");
    await user.click(save);

    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent(
      "Somebody saved this record first. Your changes are not saved.",
    );
    expect(text).toHaveValue("Called");
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();

    await user.click(
      within(notice).getByRole("button", { name: "Load the current version" }),
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(commands.closeFollowUp).toHaveBeenCalledTimes(1);

    await user.click(button(DONE_LATE));
    const again = within(await screen.findByRole("dialog"));
    await user.click(again.getByRole("button", { name: /^(Done|Save)$/ }));
    await waitFor(() =>
      expect(commands.closeFollowUp).toHaveBeenCalledTimes(2),
    );
    expect(commands.closeFollowUp.mock.calls[1]?.[0]).toMatchObject({
      version: "2027-03-01T08:00:00.999Z",
    });
  });

  it("keeps the dialog and the text after a refusal", async () => {
    commands.closeFollowUp.mockResolvedValue({
      success: false,
      code: "contacts.follow-up-closed",
      error: "This follow-up is already closed.",
    });
    const { user, text, save } = await openDone();
    await user.type(text, "Called");

    await user.click(save);

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["This follow-up is already closed."],
      ]),
    );
    expect(text).toBeInTheDocument();
    expect(text).toHaveValue("Called");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("happens once, and the dialog waits for the answer", async () => {
    const answer = answerLater(commands.closeFollowUp);
    const { user, text, day, note, save } = await openDone();

    await user.dblClick(save);
    await user.keyboard("{Escape}");

    expect(commands.closeFollowUp).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    for (const field of [text, day, note]) {
      expect(field).toHaveAttribute("readonly");
    }

    await answer({ success: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("does not happen after a cancel, and the focus goes back", async () => {
    const { user, dialog, text } = await openDone();
    await user.type(text, "Called");

    await user.click(dialog.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(button(DONE_LATE)).toHaveFocus());
    expect(commands.closeFollowUp).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("waits for the confirmation in service mode", async () => {
    const { user, text, save } = await openDone({ serviceMode: true });
    await user.type(text, "Called");
    await user.click(save);
    await answerQuestion("Service mode", "Cancel");
    expect(commands.closeFollowUp).not.toHaveBeenCalled();
    expect(text).toHaveValue("Called");

    await user.click(save);
    await answerQuestion("Service mode", "Change");

    await sentInput();
    expect(commands.closeFollowUp.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});
