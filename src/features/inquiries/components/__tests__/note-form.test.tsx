import { act, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("./inquiries-ui-fixture")).sonner);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./inquiries-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/save-note-command",
  async () => (await import("./inquiries-ui-fixture")).commandFiles.saveNote,
);

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import { NoteForm } from "../note-form";
import {
  answerLater,
  button,
  CHANGED,
  CHANGED_TEXT,
  commands,
  CONFIRMATION,
  CONNECTION_TEXT,
  DENIED,
  DENIED_TEXT,
  openWithRefresh,
  page,
  pasteInto,
  prepareBrowser,
  refresh,
  resetInquiriesUi,
  retype,
  textbox,
  toast,
  type AppOptions,
  type User,
} from "./inquiries-ui-fixture";
import { INQUIRY_ID } from "./inquiry-data";

const TOO_LONG = "Type at most 5000 characters";

let inDatabase: string | null;

function show(note: string | null, options: AppOptions = {}): User {
  inDatabase = note;
  return openWithRefresh(
    () => <NoteForm inquiryId={INQUIRY_ID} note={inDatabase} />,
    options,
  );
}

const field = () => textbox(/^(Note|Notatka)/);
const sent = () => commands.saveNote.mock.calls.map(([input]) => input);

async function save(user: User, note: string) {
  await retype(user, field(), note);
  await user.click(button("Save"));
}

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("the note of an inquiry", () => {
  it("shows the saved text and says who sees it", () => {
    show("Call after 10");

    expect(field()).toHaveValue("Call after 10");
    expect(field()).toHaveAccessibleDescription(
      "Only people in your organization see it.",
    );
  });

  it("is in the language of the page", () => {
    show(null, { locale: "pl" });

    expect(field()).toHaveValue("");
    expect(field()).toHaveAccessibleDescription(
      "Widzą ją tylko osoby z Twojej organizacji.",
    );
    expect(button("Zapisz")).toBeVisible();
  });

  it("is sent with the text that the person saw before", async () => {
    const user = show("Call after 10");

    await save(user, "Wants a discount");

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(sent()).toEqual([
      {
        id: "0190a000-0000-7000-8000-000000000101",
        note: "Wants a discount",
        noteBefore: "Call after 10",
      },
    ]);
    expect(toast.success.mock.calls).toEqual([["Note saved"]]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("can be the first one, and can be removed", async () => {
    const user = show(null);
    await save(user, "First");
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    inDatabase = "First";
    act(() => page.refresh());
    await user.clear(field());
    await user.click(button("Save"));

    await waitFor(() => expect(sent()).toHaveLength(2));
    const [first, second] = sent() as {
      note: string | null;
      noteBefore: string | null;
    }[];
    expect(first?.note).toBe("First");
    expect(["", null]).toContain(first?.noteBefore);
    expect(second?.noteBefore).toBe("First");
    expect(["", null]).toContain(second?.note);
  });

  it("of 5001 characters is not sent, and of 5000 is", async () => {
    const user = show(null);
    await pasteInto(user, field(), "a".repeat(5001));
    await user.click(button("Save"));
    expect(field()).toBeInvalid();
    expect(field()).toHaveAccessibleDescription(TOO_LONG);
    expect(commands.saveNote).not.toHaveBeenCalled();

    await pasteInto(user, field(), "b".repeat(5000));
    await user.click(button("Save"));

    await waitFor(() => expect(commands.saveNote).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject([{ note: "b".repeat(5000) }]);
    expect(screen.queryByText(TOO_LONG)).toBeNull();
  });

  it("is sent once after a double click", async () => {
    const answer = answerLater(commands.saveNote);
    const user = show(null);
    await retype(user, field(), "Call");

    await user.dblClick(button("Save"));
    await user.click(button("Save"));

    expect(commands.saveNote).toHaveBeenCalledOnce();
    await answer({ success: true });
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    expect(commands.saveNote).toHaveBeenCalledOnce();
  });
});

describe("a note that is being typed when the page refreshes", () => {
  it("stays when the saved note is the same", async () => {
    const user = show("Call after 10");
    await retype(user, field(), "Wants a discount");

    act(() => page.refresh());

    expect(field()).toHaveValue("Wants a discount");
  });

  it("never replaces a note of somebody else as if the person had seen it", async () => {
    const user = show("Call after 10");
    await retype(user, field(), "Wants a discount");

    inDatabase = "Marta called";
    act(() => page.refresh());
    await user.click(button("Save"));

    expect(sent()).not.toContainEqual({
      id: "0190a000-0000-7000-8000-000000000101",
      note: "Wants a discount",
      noteBefore: "Marta called",
    });
  });
});

describe("a note that is not saved", () => {
  it.each([
    ["a refusal", () => Promise.resolve(DENIED), DENIED_TEXT],
    [
      "a lost connection",
      () => Promise.reject(new Error("offline")),
      CONNECTION_TEXT,
    ],
  ])("because of %s stays in the field", async (_, answer, text) => {
    commands.saveNote.mockImplementationOnce(answer);
    const user = show("Call after 10");

    await save(user, "Wants a discount");

    await waitFor(() => expect(toast.error.mock.calls).toEqual([[text]]));
    expect(field()).toHaveValue("Wants a discount");
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("because somebody changed it shows a notice, and then the note of that person", async () => {
    commands.saveNote.mockResolvedValueOnce(CHANGED);
    const user = show("Call after 10");
    inDatabase = "Marta called";
    await save(user, "Wants a discount");
    expect(await screen.findByRole("alert")).toHaveTextContent(CHANGED_TEXT);
    expect(field()).toHaveValue("Wants a discount");
    expect(toast.error).not.toHaveBeenCalled();

    await user.click(button("Load the current version"));

    await waitFor(() => expect(field()).toHaveValue("Marta called"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    await save(user, "Both");
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toEqual({
      id: "0190a000-0000-7000-8000-000000000101",
      note: "Both",
      noteBefore: "Marta called",
    });
  });
});

describe("a note in service mode", () => {
  it("is saved only with the confirmation of the organization", async () => {
    const user = show(null, { serviceMode: true });
    await save(user, "Call");
    expect(await findQuestion("Service mode")).toBeVisible();
    expect(commands.saveNote).not.toHaveBeenCalled();

    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.saveNote).toHaveBeenCalledOnce());
    expect(commands.saveNote.mock.calls[0]?.[1]).toEqual(CONFIRMATION);
  });

  it("is not saved after Cancel, and the text stays", async () => {
    const user = show(null, { serviceMode: true });
    await save(user, "Call");

    await answerQuestion("Service mode", "Cancel");

    expect(field()).toHaveValue("Call");
    expect(commands.saveNote).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });
});
