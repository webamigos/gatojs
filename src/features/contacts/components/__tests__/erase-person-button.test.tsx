import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./contacts-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./contacts-ui-fixture")).routing,
);
vi.mock("../../services/commands/erase-person-command", async () => ({
  erasePersonCommand: (await import("./contacts-ui-fixture")).commands
    .erasePerson,
}));

import { answerQuestion } from "@/test/confirm-dialog";
import { ErasePersonButton } from "../erase-person-button";
import {
  ANNA_ID,
  answerLater,
  button,
  commands,
  inContactsApp,
  prepareBrowser,
  refresh,
  resetContactsUi,
  toast,
} from "./contacts-ui-fixture";

async function openDialog({ serviceMode = false, entryCount = 0 } = {}) {
  render(
    inContactsApp(
      <ErasePersonButton
        personId={ANNA_ID}
        nameToType="Zielińska"
        entryCount={entryCount}
      />,
      { serviceMode },
    ),
  );
  const user = userEvent.setup();
  await user.click(button("Remove for good"));
  const element = await screen.findByRole("dialog", {
    name: "Remove the data of this person?",
  });
  const dialog = within(element);
  return {
    user,
    element,
    dialog,
    name: dialog.getByRole("textbox", { name: /^Type Zielińska to confirm/ }),
    confirm: dialog.getByRole("button", { name: "Remove for good" }),
  };
}

beforeAll(prepareBrowser);

beforeEach(resetContactsUi);

describe("the removal of personal data", () => {
  it("says what will be removed, and starts with an empty, required field", async () => {
    const { element, name } = await openDialog();

    expect(element).toHaveAccessibleDescription(
      "The name, email, phone, address and links to companies will be removed for good. This cannot be undone. There are no entries about this person in the history of contact. Other texts are not searched. Follow-ups with this person will also be removed.",
    );
    expect(name).toHaveValue("");
    expect(name).toBeRequired();
    expect(commands.erasePerson).not.toHaveBeenCalled();
  });

  it.each([
    [
      0,
      "There are no entries about this person in the history of contact. Other texts are not searched.",
    ],
    [
      1,
      "1 entry about this person in the history of contact will also be removed. Other texts are not searched.",
    ],
    [
      2,
      "2 entries about this person in the history of contact will also be removed. Other texts are not searched.",
    ],
  ])("says what happens with %i entries", async (entryCount, text) => {
    const { element } = await openDialog({ entryCount });

    expect(element).toHaveAccessibleDescription(
      `The name, email, phone, address and links to companies will be removed for good. This cannot be undone. ${text} Follow-ups with this person will also be removed.`,
    );
  });

  it.each([
    [0, "W historii kontaktów nie ma wpisów o tej osobie."],
    [1, "Zniknie też 1 wpis o tej osobie w historii kontaktów."],
    [2, "Znikną też 2 wpisy o tej osobie w historii kontaktów."],
    [5, "Zniknie też 5 wpisów o tej osobie w historii kontaktów."],
  ])("says in Polish what happens with %i entries", async (count, text) => {
    render(
      inContactsApp(
        <ErasePersonButton
          personId={ANNA_ID}
          nameToType="Zielińska"
          entryCount={count}
        />,
        { locale: "pl" },
      ),
    );
    await userEvent.click(screen.getByRole("button"));

    expect(await screen.findByRole("dialog")).toHaveAccessibleDescription(
      expect.stringContaining(
        `${text} Inne teksty nie są przeszukiwane. Powroty z tą osobą też zostaną usunięte.`,
      ),
    );
  });

  it.each(["", "Zielinska", "zielińska", "Zieliń", "Anna Zielińska", "Anna"])(
    "is not sent after typing '%s'",
    async (typed) => {
      const { user, dialog, name, confirm } = await openDialog();
      await user.click(name);
      await user.paste(typed);

      await user.click(confirm);

      await waitFor(() =>
        expect(name).toHaveAccessibleDescription("The name is different"),
      );
      expect(name).toHaveAttribute("aria-invalid", "true");
      expect(name).toHaveFocus();
      expect(dialog.getByText("The name is different")).toBeVisible();
      expect(commands.erasePerson).not.toHaveBeenCalled();
    },
  );

  it("is sent once after the exact name, closes the dialog and refreshes the page", async () => {
    const { user, name, confirm } = await openDialog();
    await user.type(name, "Zielińska");

    await user.click(confirm);

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.erasePerson.mock.calls).toEqual([
      [
        {
          id: "0190a000-0000-7000-8000-0000000000e1",
          typedName: "Zielińska",
        },
      ],
    ]);
    expect(toast.success.mock.calls).toEqual([["Personal data removed"]]);
  });

  it("is sent after a wrong name is corrected", async () => {
    const { user, dialog, name, confirm } = await openDialog();
    await user.type(name, "Ziel{Enter}");
    await dialog.findByText("The name is different");

    await user.type(name, "ińska");
    await user.click(confirm);

    await waitFor(() => expect(commands.erasePerson).toHaveBeenCalledTimes(1));
    expect(dialog.queryByText("The name is different")).toBeNull();
  });

  it("keeps the dialog and the typed name after a refusal", async () => {
    commands.erasePerson.mockResolvedValue({
      success: false,
      code: "core.denied",
      error: "You do not have permission",
    });
    const { user, name, confirm } = await openDialog();
    await user.type(name, "Zielińska");

    await user.click(confirm);

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([["You do not have permission"]]),
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(name).toHaveValue("Zielińska");
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("cannot be sent twice or left while it runs", async () => {
    const answer = answerLater(commands.erasePerson);
    const { user, dialog, name, confirm } = await openDialog();
    await user.type(name, "Zielińska");

    await user.dblClick(confirm);
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    await user.keyboard("{Escape}");

    expect(commands.erasePerson).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(name).toHaveAttribute("readonly");

    await answer({ success: true });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("sends nothing after a cancel, forgets the typed name and gives the focus back", async () => {
    const { user, dialog, name } = await openDialog();
    await user.type(name, "Zielińska");

    await user.click(dialog.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(button("Remove for good")).toHaveFocus());
    expect(commands.erasePerson).not.toHaveBeenCalled();

    await user.click(button("Remove for good"));
    expect(await screen.findByRole("textbox")).toHaveValue("");
  });

  it("is not sent when the question of service mode is cancelled", async () => {
    const { user, name, confirm } = await openDialog({ serviceMode: true });
    await user.type(name, "Zielińska");
    await user.click(confirm);

    await answerQuestion("Service mode", "Cancel");

    expect(commands.erasePerson).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("is sent with the confirmation of service mode", async () => {
    const { user, name, confirm } = await openDialog({ serviceMode: true });
    await user.type(name, "Zielińska");
    await user.click(confirm);

    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.erasePerson).toHaveBeenCalledTimes(1));
    expect(commands.erasePerson.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});
