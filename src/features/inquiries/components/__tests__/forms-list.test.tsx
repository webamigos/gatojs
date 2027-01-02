import { act, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("./inquiries-ui-fixture")).sonner);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./inquiries-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/change-form-address-command",
  async () =>
    (await import("./inquiries-ui-fixture")).commandFiles.changeAddress,
);
vi.mock(
  "../../services/commands/close-form-command",
  async () => (await import("./inquiries-ui-fixture")).commandFiles.closeForm,
);
vi.mock(
  "../../services/commands/open-form-command",
  async () => (await import("./inquiries-ui-fixture")).commandFiles.openForm,
);

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import { FormsList } from "../forms-list";
import {
  answerLater,
  button,
  CLOSED_ROW,
  commands,
  CONFIRMATION,
  CONNECTION_TEXT,
  DENIED,
  DENIED_TEXT,
  FORM_URL,
  navigate,
  open,
  OPEN_ROW,
  prepareBrowser,
  refresh,
  resetInquiriesUi,
  textbox,
  toast,
  type AppOptions,
  type User,
} from "./inquiries-ui-fixture";

const QUESTION = "Change the address of the form “Website”?";
const BOTH = [OPEN_ROW, CLOSED_ROW];

const show = (options: AppOptions = {}) =>
  open(<FormsList forms={BOTH} />, options);

async function agreeToNewAddress(user: User) {
  const dialog = await findQuestion(QUESTION);
  await user.click(within(dialog).getByRole("button", { name: /^Change/ }));
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
}

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("the list of forms", () => {
  it.each([
    ["en", "There are no forms yet. Add the first one."],
    ["pl", "Nie ma jeszcze formularzy. Dodaj pierwszy."],
  ] as const)("says in %s that there are none", (locale, text) => {
    open(<FormsList forms={[]} />, { locale });

    expect(screen.getByText(text)).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("shows each form with its title, its address and a link to its page", () => {
    show();

    expect(screen.getByText("Website")).toBeVisible();
    expect(screen.getByText("Old fair")).toBeVisible();
    expect(textbox("Address of the form: Website")).toHaveValue(FORM_URL);
    expect(textbox("Address of the form: Old fair")).toHaveValue(
      "https://app.example.com/forms/second",
    );
    expect(
      screen.getByRole("link", { name: "Change: Website" }),
    ).toHaveAttribute(
      "href",
      "/inquiries/forms/0190a000-0000-7000-8000-000000000001",
    );
    expect(
      screen.getByRole("link", { name: "Change: Old fair" }),
    ).toHaveAttribute(
      "href",
      "/inquiries/forms/0190a000-0000-7000-8000-000000000002",
    );
    expect(
      screen.queryByText("There are no forms yet. Add the first one."),
    ).toBeNull();
  });

  it("says that an open form is open and can only be closed", () => {
    open(<FormsList forms={[OPEN_ROW]} />);

    expect(screen.getByText("Open")).toBeVisible();
    expect(screen.queryByText("Closed")).toBeNull();
    expect(button("Close: Website")).toHaveTextContent("Close");
    expect(screen.queryByRole("button", { name: /^Open/ })).toBeNull();
  });

  it("says that a closed form is closed and can only be opened", () => {
    open(<FormsList forms={[CLOSED_ROW]} />);

    expect(screen.getByText("Closed")).toBeVisible();
    expect(button("Open: Old fair")).toHaveTextContent("Open");
    expect(screen.queryByRole("button", { name: /^Close/ })).toBeNull();
  });

  it("names every action with the title of its form in Polish", () => {
    show({ locale: "pl" });

    for (const name of [
      "Zmień adres: Website",
      "Zamknij: Website",
      "Zmień adres: Old fair",
      "Otwórz: Old fair",
    ]) {
      expect(button(name)).toBeEnabled();
    }
  });
});

describe("closing and opening a form", () => {
  it.each([
    [
      "closes the open one",
      "Close: Website",
      "closeForm",
      "openForm",
      "0190a000-0000-7000-8000-000000000001",
      "Form closed",
    ],
    [
      "opens the closed one",
      "Open: Old fair",
      "openForm",
      "closeForm",
      "0190a000-0000-7000-8000-000000000002",
      "Form opened",
    ],
  ] as const)(
    "%s, says so and loads the list again",
    async (_name, action, command, other, id, text) => {
      const user = show();

      await user.click(button(action));

      await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
      expect(commands[command].mock.calls).toEqual([[{ id }]]);
      expect(toast.success.mock.calls).toEqual([[text]]);
      expect(commands[other]).not.toHaveBeenCalled();
      expect(commands.changeAddress).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    },
  );

  it("shows the message of a refusal and can be used again", async () => {
    commands.closeForm.mockResolvedValueOnce(DENIED);
    const user = show();

    await user.click(button("Close: Website"));

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([[DENIED_TEXT]]),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    await user.click(button("Close: Website"));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  });

  it("says that the connection was lost", async () => {
    commands.openForm.mockRejectedValueOnce(new Error("offline"));
    const user = show();

    await user.click(button("Open: Old fair"));

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([[CONNECTION_TEXT]]),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("sends nothing twice while it waits", async () => {
    const answer = answerLater(commands.closeForm);
    const user = show();

    await user.dblClick(button("Close: Website"));
    await user.click(button("Close: Website"));

    expect(commands.closeForm).toHaveBeenCalledOnce();
    await answer({ success: true });
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(commands.closeForm).toHaveBeenCalledOnce();
  });
});

describe("a new address", () => {
  it("is asked about first, with what happens to the old one", async () => {
    const user = show();

    await user.click(button("Change the address: Website"));

    expect(await findQuestion(QUESTION)).toHaveAccessibleDescription(
      "The old address stops working at once. Correct the link on your website.",
    );
    expect(commands.changeAddress).not.toHaveBeenCalled();
  });

  it("is not made after Cancel", async () => {
    const user = show();
    await user.click(button("Change the address: Website"));

    await answerQuestion(QUESTION, "Cancel");
    await act(async () => undefined);

    expect(commands.changeAddress).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("is made for this form after a yes, and the list loads again", async () => {
    const user = show();
    await user.click(button("Change the address: Website"));

    await agreeToNewAddress(user);

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(commands.changeAddress.mock.calls).toEqual([
      [{ id: "0190a000-0000-7000-8000-000000000001" }],
    ]);
    expect(toast.success.mock.calls).toEqual([["The form has a new address"]]);
    expect(commands.closeForm).not.toHaveBeenCalled();
  });
});

describe("the list in service mode", () => {
  it.each([
    ["Close: Website", "closeForm", "0190a000-0000-7000-8000-000000000001"],
    ["Open: Old fair", "openForm", "0190a000-0000-7000-8000-000000000002"],
  ] as const)(
    "sends the confirmation of the organization with %s",
    async (action, command, id) => {
      const user = show({ serviceMode: true });

      await user.click(button(action));
      expect(await findQuestion("Service mode")).toBeVisible();
      expect(commands[command]).not.toHaveBeenCalled();
      await answerQuestion("Service mode", "Change");

      await waitFor(() =>
        expect(commands[command].mock.calls).toEqual([[{ id }, CONFIRMATION]]),
      );
    },
  );

  it("asks about the address and then about the organization", async () => {
    const user = show({ serviceMode: true });
    await user.click(button("Change the address: Website"));

    await agreeToNewAddress(user);
    await answerQuestion("Service mode", "Change");

    await waitFor(() =>
      expect(commands.changeAddress.mock.calls).toEqual([
        [{ id: "0190a000-0000-7000-8000-000000000001" }, CONFIRMATION],
      ]),
    );
  });

  it("changes nothing after Cancel", async () => {
    const user = show({ serviceMode: true });
    await user.click(button("Close: Website"));

    await answerQuestion("Service mode", "Cancel");

    await waitFor(() =>
      expect(button("Close: Website")).not.toHaveAttribute(
        "aria-disabled",
        "true",
      ),
    );
    expect(commands.closeForm).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
