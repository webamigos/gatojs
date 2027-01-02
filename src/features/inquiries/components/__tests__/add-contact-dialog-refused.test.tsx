import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("./inquiries-ui-fixture")).sonner);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./inquiries-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/link-contact-command",
  async () => (await import("./inquiries-ui-fixture")).commandFiles.linkContact,
);
vi.mock(
  "../../services/commands/create-contact-command",
  async () =>
    (await import("./inquiries-ui-fixture")).commandFiles.createContact,
);

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import {
  companyField,
  dialog,
  EXISTING_COMPANY,
  NEW_COMPANY,
  NO_COMPANY,
  openDialog,
  radio,
  resetAddContact,
  saveButton,
} from "./add-contact-fixture";
import {
  answerLater,
  chooseIn,
  commands,
  CONFIRMATION,
  CONNECTION_TEXT,
  DENIED,
  DENIED_TEXT,
  formOf,
  pasteInto,
  prepareBrowser,
  refresh,
  retype,
  textbox,
  toast,
} from "./inquiries-ui-fixture";

const FIRST_NAME = /^First name/;
const LAST_NAME = /^Last name/;
const EMAIL = /^Email/;
const PHONE = /^Phone/;

beforeAll(prepareBrowser);

beforeEach(resetAddContact);

describe("a wrong person in the dialog", () => {
  it.each([
    [
      FIRST_NAME,
      "a".repeat(101),
      "Type a first name of at most 100 characters",
    ],
    [
      LAST_NAME,
      "a".repeat(101),
      "Type a last name of at most 100 characters, or a first name",
    ],
    [EMAIL, "anna", "Type a correct email"],
    [PHONE, "1".repeat(41), "Type a phone of at most 40 characters"],
  ])("is explained in %s and not sent", async (name, text, why) => {
    const user = await openDialog();
    await pasteInto(user, textbox(name), text);

    await user.click(saveButton());

    await waitFor(() => expect(textbox(name)).toBeInvalid());
    expect(textbox(name)).toHaveAccessibleDescription(why);
    expect(textbox(name)).toHaveFocus();
    expect(commands.createContact).not.toHaveBeenCalled();
  });

  it("needs a first name or a last name", async () => {
    const user = await openDialog({ name: null });

    await user.click(saveButton());

    await waitFor(() => expect(textbox(LAST_NAME)).toBeInvalid());
    expect(textbox(LAST_NAME)).toHaveAccessibleDescription(
      "Type a last name of at most 100 characters, or a first name",
    );
    expect(textbox(LAST_NAME)).toHaveFocus();
    expect(textbox(FIRST_NAME)).not.toBeInvalid();
    expect(commands.createContact).not.toHaveBeenCalled();

    await user.type(textbox(FIRST_NAME), "Anna");
    await user.click(saveButton());

    await waitFor(() => expect(commands.createContact).toHaveBeenCalledOnce());
  });

  it("has the focus in the first wrong field", async () => {
    const user = await openDialog();
    await pasteInto(user, textbox(PHONE), "1".repeat(41));
    await retype(user, textbox(EMAIL), "anna");
    await user.click(radio(EXISTING_COMPANY));

    await user.click(saveButton());

    await waitFor(() => expect(textbox(EMAIL)).toHaveFocus());
    expect(textbox(EMAIL)).toBeInvalid();
    expect(textbox(PHONE)).toBeInvalid();
    expect(companyField()).toBeInvalid();
    expect(textbox(FIRST_NAME)).not.toBeInvalid();
    expect(commands.createContact).not.toHaveBeenCalled();
  });

  it("needs a chosen company when it is to come from contacts", async () => {
    const user = await openDialog();
    await user.click(radio(EXISTING_COMPANY));

    await user.click(saveButton());

    await waitFor(() => expect(companyField()).toBeInvalid());
    expect(companyField()).toHaveAccessibleDescription("Choose a company");
    expect(companyField()).toHaveFocus();
    expect(commands.createContact).not.toHaveBeenCalled();

    await chooseIn(user, companyField(), "Contoso");
    await user.click(saveButton());

    await waitFor(() => expect(commands.createContact).toHaveBeenCalledOnce());
  });
});

describe("a person who is not added to contacts", () => {
  it.each([
    ["a refusal", () => Promise.resolve(DENIED), DENIED_TEXT],
    [
      "a lost connection",
      () => Promise.reject(new Error("offline")),
      CONNECTION_TEXT,
    ],
  ])("because of %s stays in the dialog", async (_, answer, text) => {
    commands.createContact.mockImplementationOnce(answer);
    const user = await openDialog();
    await retype(user, textbox(FIRST_NAME), "Ania");
    await user.click(radio(NO_COMPANY));

    await user.click(saveButton());

    await waitFor(() => expect(toast.error.mock.calls).toEqual([[text]]));
    expect(dialog()).toBeVisible();
    expect(textbox(FIRST_NAME)).toHaveValue("Ania");
    expect(radio(NO_COMPANY)).toBeChecked();
    expect(toast.success).not.toHaveBeenCalled();

    await user.click(saveButton());

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.createContact).toHaveBeenCalledTimes(2);
  });

  it("is sent once after a double click", async () => {
    const answer = answerLater(commands.createContact);
    const user = await openDialog();

    await user.dblClick(saveButton());
    await user.click(saveButton());

    expect(commands.createContact).toHaveBeenCalledOnce();
    await answer({ success: true });
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    expect(commands.createContact).toHaveBeenCalledOnce();
  });

  it("keeps the dialog open after Escape until the answer comes", async () => {
    const answer = answerLater(commands.createContact);
    const user = await openDialog();
    await user.click(saveButton());
    expect(commands.createContact).toHaveBeenCalledOnce();

    await user.keyboard("{Escape}");

    expect(dialog()).toBeVisible();
    await answer(DENIED);
    expect(textbox(LAST_NAME)).toHaveValue("Kowalska");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("does not reload the page", async () => {
    await openDialog();

    const isLeftToBrowser = fireEvent.submit(formOf(textbox(LAST_NAME)));

    expect(isLeftToBrowser).toBe(false);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("is sent once after Enter pressed twice", async () => {
    const answer = answerLater(commands.createContact);
    const user = await openDialog();

    await user.type(textbox(LAST_NAME), "{Enter}{Enter}");

    expect(commands.createContact).toHaveBeenCalledOnce();
    await answer({ success: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.createContact).toHaveBeenCalledOnce();
  });
});

describe("adding a person in service mode", () => {
  it("waits for the confirmation, and keeps the dialog after Cancel", async () => {
    const user = await openDialog({}, { serviceMode: true });
    await retype(user, textbox(FIRST_NAME), "Ania");
    await user.click(saveButton());
    await answerQuestion("Service mode", "Cancel");
    expect(commands.createContact).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(textbox(FIRST_NAME)).toHaveValue("Ania");
    expect(radio(NEW_COMPANY)).toBeChecked();

    await user.click(saveButton());
    expect(await findQuestion("Service mode")).toBeVisible();
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.createContact).toHaveBeenCalledOnce());
    expect(commands.createContact.mock.calls[0]?.[1]).toEqual(CONFIRMATION);
  });
});
