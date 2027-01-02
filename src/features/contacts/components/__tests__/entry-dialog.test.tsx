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

// WHY: the library copies the methods of Date when it loads, and a fake Date has none to copy.
import "react-day-picker";
import { answerQuestion } from "@/test/confirm-dialog";
import {
  ABOUT_PERSON,
  ENTRY,
  onePage,
  openEntry,
  openHistory,
  type User,
} from "./contact-history-fixture";
import {
  answerLater,
  button,
  commands,
  JAN_ID,
  prepareBrowser,
  refresh,
  resetContactsUi,
  toast,
} from "./contacts-ui-fixture";

const WRONG_TEXT = "Enter a text of up to 5000 characters";
const WRONG_MOMENT = "Enter a day and a time, at most one day ahead";

const fetchOptions = vi.fn<(address: string) => Promise<Response>>();

type HistoryOptions = NonNullable<Parameters<typeof openHistory>[0]>;

async function findEntryDialog(name: string) {
  const dialog = within(await screen.findByRole("dialog", { name }));
  return {
    dialog,
    text: dialog.getByRole("textbox", { name: /^What happened/ }),
    day: dialog.getByRole("textbox", { name: /^Day/ }),
    time: dialog.getByLabelText(/^Time/),
    kind: dialog.getByRole("combobox", { name: /^Kind/ }),
    save: dialog.getByRole("button", { name: "Save" }),
  };
}

async function openNew(options: HistoryOptions = {}) {
  const user = openHistory({ timezone: "Europe/Warsaw", ...options });
  await user.click(button("Add an entry"));
  return { user, ...(await findEntryDialog("New entry")) };
}

async function openSaved(options: HistoryOptions = {}) {
  const user = openHistory({ timezone: "Europe/Warsaw", ...options });
  await openEntry(user, "Asked for a quote", /^Change/);
  return { user, ...(await findEntryDialog("Change the entry")) };
}

async function retype(user: User, field: HTMLElement, text: string) {
  await user.clear(field);
  if (text !== "") {
    await user.type(field, text);
  }
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2027-03-01T09:30:20.500Z"),
  });
  fetchOptions.mockReset().mockImplementation(async () =>
    Response.json({
      options: [{ value: JAN_ID, label: "Jan Kowalski" }],
      hasMore: false,
    }),
  );
  vi.stubGlobal("fetch", fetchOptions);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the dialog of a new entry", () => {
  it("starts with a note of now in the time zone of the organization", async () => {
    const { text, day, time, kind } = await openNew();

    expect(text).toHaveValue("");
    expect(day).toHaveValue("03/01/2027");
    expect(time).toHaveValue("10:30");
    expect(kind).toHaveTextContent("Note");
  });

  it("sends the text and this company, and no time when nobody touched it", async () => {
    const { user, text, save } = await openNew();
    await user.type(text, "First{Enter}Second");

    await user.click(save);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.addEntry).toHaveBeenCalledTimes(1);
    const input = commands.addEntry.mock.calls[0]?.[0];
    expect(input).toEqual({
      kind: "note",
      text: "First\nSecond",
      companyId: "0190a000-0000-7000-8000-000000000001",
      personId: null,
    });
    expect(toast.success.mock.calls).toEqual([["Entry saved"]]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("sends this person on the page of a person", async () => {
    const { user, text, save } = await openNew({ about: ABOUT_PERSON });
    await user.type(text, "Called");

    await user.click(save);

    await waitFor(() => expect(commands.addEntry).toHaveBeenCalledTimes(1));
    expect(commands.addEntry.mock.calls[0]?.[0]).toMatchObject({
      companyId: null,
      personId: "0190a000-0000-7000-8000-0000000000e1",
    });
  });

  it("sends the kind, the other party and the typed time of the organization", async () => {
    const { user, dialog, text, day, time, kind, save } = await openNew();
    if (kind instanceof HTMLSelectElement) {
      await user.selectOptions(kind, "Meeting");
    } else {
      await user.click(kind);
      await user.click(await screen.findByRole("option", { name: "Meeting" }));
    }
    await user.type(text, "Signed");
    await retype(user, day, "2/20/2027");
    await retype(user, time, "08:15");
    await user.click(dialog.getByRole("combobox", { name: /^Person/ }));
    await user.click(
      await screen.findByRole("option", { name: "Jan Kowalski" }),
    );

    await user.click(save);

    await waitFor(() => expect(commands.addEntry).toHaveBeenCalledTimes(1));
    expect(commands.addEntry.mock.calls[0]?.[0]).toEqual({
      kind: "meeting",
      text: "Signed",
      occurredAt: "2027-02-20T07:15:00.000Z",
      companyId: "0190a000-0000-7000-8000-000000000001",
      personId: "0190a000-0000-7000-8000-0000000000b2",
    });
    expect(fetchOptions.mock.calls[0]?.[0]).toMatch(
      /^\/api\/contacts\/people\/options/,
    );
  });

  it("looks for a company on the page of a person", async () => {
    const { user, dialog } = await openNew({ about: ABOUT_PERSON });

    await user.click(dialog.getByRole("combobox", { name: /^Company/ }));

    await waitFor(() => expect(fetchOptions).toHaveBeenCalled());
    expect(fetchOptions.mock.calls[0]?.[0]).toMatch(
      /^\/api\/contacts\/companies\/options/,
    );
  });
});

describe("a wrong field of an entry", () => {
  it.each(["", "   ", "x".repeat(5001)])(
    "is the text, case %#",
    async (typed) => {
      const { user, text, save } = await openNew();
      await user.click(text);
      await user.paste(typed);

      await user.click(save);

      await waitFor(() => expect(text).toHaveAccessibleDescription(WRONG_TEXT));
      expect(text).toHaveAttribute("aria-invalid", "true");
      expect(text).toHaveFocus();
      expect(screen.queryByText(WRONG_MOMENT)).toBeNull();
      expect(commands.addEntry).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["an empty day", "", "10:30"],
    ["a day that is not there", "2/30/2027", "10:30"],
    ["an empty time", "2/20/2027", ""],
  ])("is %s", async (_name, typedDay, typedTime) => {
    const { user, text, day, time, save } = await openNew();
    await user.type(text, "Called");
    await retype(user, day, typedDay);
    await retype(user, time, typedTime);

    await user.click(save);

    expect(await screen.findAllByText(WRONG_MOMENT)).not.toEqual([]);
    await waitFor(() =>
      expect(document.activeElement).toHaveAttribute("aria-invalid", "true"),
    );
    expect([day, time]).toContain(document.activeElement);
    expect(text).not.toHaveAttribute("aria-invalid", "true");
    expect(commands.addEntry).not.toHaveBeenCalled();
  });

  it("is sent after it is corrected", async () => {
    const { user, text, save } = await openNew();
    await user.click(save);
    await screen.findByText(WRONG_TEXT);

    await user.type(text, "Called");
    await user.click(save);

    await waitFor(() => expect(commands.addEntry).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(WRONG_TEXT)).toBeNull();
  });
});

describe("coming back after a new entry", () => {
  const WRONG_COME_BACK = "Enter a day from today to five years ahead";

  const comeBackOn = () =>
    screen.getByRole("textbox", { name: /^Come back on/ });
  const reason = () => screen.queryByRole("combobox", { name: /^Reason/ });

  async function openCalled(options: HistoryOptions = {}) {
    const opened = await openNew(options);
    await opened.user.type(opened.text, "Called");
    return opened;
  }

  it("is optional, and asks for a reason only once there is a day", async () => {
    const { user } = await openNew();

    expect(comeBackOn()).toHaveValue("");
    expect(comeBackOn()).not.toBeRequired();
    expect(reason()).toBeNull();

    await user.type(comeBackOn(), "3/10/2027");
    await user.tab();

    await waitFor(() => expect(reason()).toBeVisible());
    expect(reason()).not.toBeRequired();
  });

  it("is sent with the day and the reason", async () => {
    const { user, save } = await openCalled();
    await user.type(comeBackOn(), "3/10/2027");
    await user.tab();
    await user.click(await screen.findByRole("combobox", { name: /^Reason/ }));
    await user.click(await screen.findByRole("option", { name: "Quote sent" }));

    await user.click(save);

    await waitFor(() => expect(commands.addEntry).toHaveBeenCalledTimes(1));
    expect(commands.addEntry.mock.calls[0]?.[0]).toStrictEqual({
      kind: "note",
      text: "Called",
      companyId: "0190a000-0000-7000-8000-000000000001",
      personId: null,
      followUp: {
        dueOn: "2027-03-10",
        reasonId: "0190a000-0000-7000-8000-0000000000a1",
        note: null,
      },
    });
  });

  it("is sent without a reason on the page of a person", async () => {
    const { user, save } = await openCalled({ about: ABOUT_PERSON });
    await user.type(comeBackOn(), "3/1/2027");

    await user.click(save);

    await waitFor(() => expect(commands.addEntry).toHaveBeenCalledTimes(1));
    expect(commands.addEntry.mock.calls[0]?.[0]).toStrictEqual({
      kind: "note",
      text: "Called",
      companyId: null,
      personId: "0190a000-0000-7000-8000-0000000000e1",
      followUp: { dueOn: "2027-03-01", reasonId: null, note: null },
    });
  });

  it("is not in what is sent without a day", async () => {
    const { user, save } = await openCalled();
    await user.type(comeBackOn(), "3/10/2027");
    await user.tab();
    await user.click(await screen.findByRole("combobox", { name: /^Reason/ }));
    await user.click(await screen.findByRole("option", { name: "Quote sent" }));
    await user.clear(comeBackOn());

    await user.click(save);

    await waitFor(() => expect(commands.addEntry).toHaveBeenCalledTimes(1));
    expect(commands.addEntry.mock.calls[0]?.[0]).toStrictEqual({
      kind: "note",
      text: "Called",
      companyId: "0190a000-0000-7000-8000-000000000001",
      personId: null,
    });
  });

  it.each([
    ["yesterday", "2/28/2027"],
    ["one day after five years", "3/2/2032"],
    ["a day that is not in the calendar", "2030-02-31"],
  ])("does not send the entry with %s", async (_name, typed) => {
    const { user, text, day, save } = await openCalled();
    await user.type(comeBackOn(), typed);

    await user.click(save);

    await waitFor(() =>
      expect(comeBackOn()).toHaveAccessibleDescription(WRONG_COME_BACK),
    );
    expect(comeBackOn()).toHaveAttribute("aria-invalid", "true");
    expect(comeBackOn()).toHaveFocus();
    expect(text).not.toHaveAttribute("aria-invalid", "true");
    expect(day).not.toHaveAttribute("aria-invalid", "true");
    expect(commands.addEntry).not.toHaveBeenCalled();
  });

  it("is not offered for a saved entry", async () => {
    await openSaved();

    expect(screen.queryByRole("textbox", { name: /^Come back on/ })).toBeNull();
    expect(reason()).toBeNull();
  });
});

describe("the dialog of a saved entry", () => {
  it("shows the saved values", async () => {
    const { dialog, text, day, time, kind } = await openSaved();

    expect(text).toHaveValue("Asked for a quote");
    expect(day).toHaveValue("03/01/2027");
    expect(time).toHaveValue("04:30");
    expect(kind).toHaveTextContent("Call");
    expect(dialog.getByRole("combobox", { name: /^Person/ })).toHaveValue(
      "Anna Zielińska",
    );
  });

  it("sends the id, the version and both parties, without an untouched time", async () => {
    const { user, text, save } = await openSaved();
    await retype(user, text, "Signed");

    await user.click(save);

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(commands.updateEntry.mock.calls).toEqual([
      [
        {
          id: "0190a000-0000-7000-8000-0000000000f1",
          version: "2027-03-01T09:00:00.000Z",
          kind: "call",
          text: "Signed",
          companyId: "0190a000-0000-7000-8000-000000000001",
          personId: "0190a000-0000-7000-8000-0000000000e1",
        },
      ],
    ]);
    expect(commands.addEntry).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("sends the time when only the time was changed", async () => {
    const { user, time, save } = await openSaved();
    await retype(user, time, "05:45");

    await user.click(save);

    await waitFor(() => expect(commands.updateEntry).toHaveBeenCalledTimes(1));
    expect(commands.updateEntry.mock.calls[0]?.[0]).toMatchObject({
      occurredAt: "2027-03-01T04:45:00.000Z",
    });
  });

  it("keeps what was typed when somebody saved first, and offers the current one", async () => {
    commands.updateEntry.mockResolvedValue({
      success: false,
      code: "core.record-changed",
      error: "Somebody saved this record first. Your changes are not saved.",
    });
    const { user, text, save } = await openSaved({
      afterRefresh: onePage({ ...ENTRY, text: "Text of Olga" }),
    });
    await retype(user, text, "Signed");
    await user.click(save);

    const notice = await screen.findByRole("alert");
    expect(notice).toHaveTextContent(
      "Somebody saved this record first. Your changes are not saved.",
    );
    expect(text).toHaveValue("Signed");
    expect(toast.error).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();

    await user.click(
      within(notice).getByRole("button", { name: "Load the current version" }),
    );

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(commands.updateEntry).toHaveBeenCalledTimes(1);
    expect(await screen.findAllByText("Text of Olga")).not.toEqual([]);
  });
});

describe("sending an entry", () => {
  it("keeps the dialog and the text after a refusal", async () => {
    commands.addEntry.mockResolvedValue({
      success: false,
      code: "contacts.person-erased",
      error: "The data of this person was removed",
    });
    const { user, text, save } = await openNew();
    await user.type(text, "Called");

    await user.click(save);

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["The data of this person was removed"],
      ]),
    );
    expect(text).toHaveValue("Called");
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("happens once, and the dialog waits for the answer", async () => {
    const answer = answerLater(commands.addEntry);
    const { user, text, save } = await openNew();
    await user.type(text, "Called");

    await user.dblClick(save);
    await user.keyboard("{Escape}");

    expect(commands.addEntry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(text).toHaveAttribute("readonly");

    await answer({ success: true, data: { id: ENTRY.id } });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("does not happen after a cancel", async () => {
    const { user, dialog, text } = await openNew();
    await user.type(text, "Called");

    await user.click(dialog.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.addEntry).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("waits for the confirmation in service mode", async () => {
    const { user, text, save } = await openNew({ serviceMode: true });
    await user.type(text, "Called");
    await user.click(save);
    await answerQuestion("Service mode", "Cancel");
    expect(commands.addEntry).not.toHaveBeenCalled();
    expect(text).toHaveValue("Called");

    await user.click(save);
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.addEntry).toHaveBeenCalledTimes(1));
    expect(commands.addEntry.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});
