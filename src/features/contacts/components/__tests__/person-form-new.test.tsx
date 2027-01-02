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
vi.mock("../../services/commands/create-person-command", async () => ({
  createPersonCommand: (await import("./contacts-ui-fixture")).commands
    .createPerson,
}));
vi.mock("../../services/commands/update-person-command", async () => ({
  updatePersonCommand: (await import("./contacts-ui-fixture")).commands
    .updatePerson,
}));

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import { PersonForm } from "../person-form";
import {
  answerLater,
  button,
  combobox,
  commands,
  inContactsApp,
  navigate,
  PIOTR_ID,
  prepareBrowser,
  refresh,
  resetContactsUi,
  textbox,
  toast,
} from "./contacts-ui-fixture";

const NAME_PROBLEM = "Enter a first name or a last name, up to 100 characters";

function openForm({ serviceMode = false } = {}) {
  render(inContactsApp(<PersonForm />, { serviceMode }));
  return userEvent.setup();
}

type User = ReturnType<typeof openForm>;

async function nameAndSave(user: User) {
  await user.type(textbox("Last name"), "Zielińska");
  await user.click(button("Save"));
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  commands.createPerson.mockResolvedValue({
    success: true,
    data: { id: PIOTR_ID },
  });
});

describe("the form of a new person", () => {
  it("has eight labelled, empty fields and a way back to the list", () => {
    openForm();

    expect(screen.getAllByRole("textbox")).toHaveLength(7);
    for (const label of [
      "First name",
      "Last name",
      "Email",
      "Phone",
      "Street and number",
      "Postal code",
      "City",
    ]) {
      expect(textbox(label)).toHaveValue("");
    }
    expect(combobox("Country")).toHaveValue("");
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute(
      "href",
      "/contacts/people",
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sends everything that was typed once, tells about it and opens the person", async () => {
    const user = openForm();
    await user.type(textbox("First name"), "Anna");
    await user.type(textbox("Last name"), "Zielińska");
    await user.type(textbox("Email"), "anna@mail.test");
    await user.type(textbox("Phone"), "+48 600 300 400");

    await user.click(button("Save"));

    await waitFor(() =>
      expect(navigate.mock.calls).toEqual([
        ["/contacts/people/0190a000-0000-7000-8000-0000000000e2"],
      ]),
    );
    expect(commands.createPerson.mock.calls).toEqual([
      [
        {
          firstName: "Anna",
          lastName: "Zielińska",
          email: "anna@mail.test",
          phone: "+48 600 300 400",
          street: "",
          postalCode: "",
          city: "",
          country: "",
        },
      ],
    ]);
    expect(commands.updatePerson).not.toHaveBeenCalled();
    expect(toast.success.mock.calls).toEqual([["Person added"]]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each(["First name", "Last name"])("needs only the %s", async (label) => {
    const user = openForm();

    await user.type(textbox(label), "Anna");
    await user.click(button("Save"));

    await waitFor(() => expect(commands.createPerson).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(NAME_PROBLEM)).toBeNull();
  });
});

describe("a new person that is saved without an answer about the id", () => {
  it("leads to the list of people", async () => {
    commands.createPerson.mockResolvedValue({ success: true });
    const user = openForm();

    await nameAndSave(user);

    await waitFor(() =>
      expect(navigate.mock.calls).toEqual([["/contacts/people"]]),
    );
    expect(toast.success.mock.calls).toEqual([["Person added"]]);
  });
});

describe("wrong values in the form of a new person", () => {
  it.each(["", "   "])(
    "are explained at the last name when both names are '%s', and can be corrected",
    async (typed) => {
      const user = openForm();
      if (typed !== "") {
        await user.type(textbox("First name"), typed);
        await user.type(textbox("Last name"), typed);
      }

      await user.click(button("Save"));

      await screen.findByText(NAME_PROBLEM);
      expect(textbox("Last name")).toHaveAttribute("aria-invalid", "true");
      expect(textbox("Last name")).toHaveAccessibleDescription(NAME_PROBLEM);
      expect(textbox("First name")).not.toHaveAttribute("aria-invalid", "true");
      expect(commands.createPerson).not.toHaveBeenCalled();

      await user.type(textbox("First name"), "Anna");
      await user.click(button("Save"));

      await waitFor(() =>
        expect(commands.createPerson).toHaveBeenCalledTimes(1),
      );
      expect(screen.queryByText(NAME_PROBLEM)).toBeNull();
    },
  );

  it("are explained at the email, which stays as typed", async () => {
    const user = openForm();
    await user.type(textbox("Email"), "x");

    await nameAndSave(user);

    const text = "Enter an email such as office@example.com";
    await screen.findByText(text);
    expect(textbox("Email")).toHaveAccessibleDescription(text);
    expect(textbox("Email")).toHaveAttribute("aria-invalid", "true");
    expect(textbox("Email")).toHaveValue("x");
    expect(textbox("Last name")).not.toHaveAttribute("aria-invalid", "true");
    expect(commands.createPerson).not.toHaveBeenCalled();
  });

  it("are explained at a first name and a phone that are too long", async () => {
    const user = openForm();
    await user.click(textbox("First name"));
    await user.paste("x".repeat(101));
    await user.click(textbox("Phone"));
    await user.paste("1".repeat(41));

    await user.click(button("Save"));

    await waitFor(() =>
      expect(textbox("First name")).toHaveAccessibleDescription(
        "Enter up to 100 characters",
      ),
    );
    expect(textbox("Phone")).toHaveAccessibleDescription(
      "Enter up to 40 characters",
    );
    expect(commands.createPerson).not.toHaveBeenCalled();
  });
});

describe("a new person that is not saved", () => {
  it("shows the reason of the refusal and keeps the values", async () => {
    commands.createPerson.mockResolvedValue({
      success: false,
      code: "contacts.save-failed",
      error: "The change could not be saved. Try again",
    });
    const user = openForm();

    await nameAndSave(user);

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["The change could not be saved. Try again"],
      ]),
    );
    expect(textbox("Last name")).toHaveValue("Zielińska");
    expect(toast.success).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("tells about a lost connection, keeps the values and can be sent again", async () => {
    commands.createPerson.mockRejectedValueOnce(new Error("offline"));
    const user = openForm();

    await nameAndSave(user);

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    expect(textbox("Last name")).toHaveValue("Zielińska");
    expect(navigate).not.toHaveBeenCalled();

    await user.click(button("Save"));

    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
  });

  it("cannot be changed or sent for the second time while it is saved", async () => {
    const answer = answerLater(commands.createPerson);
    const user = openForm();
    await nameAndSave(user);
    await waitFor(() => expect(commands.createPerson).toHaveBeenCalledTimes(1));

    for (const field of screen.getAllByRole("textbox")) {
      expect(field).toHaveAttribute("readonly");
    }
    await user.click(button("Save"));
    await user.type(textbox("Last name"), " again{Enter}");

    expect(textbox("Last name")).toHaveValue("Zielińska");
    expect(commands.createPerson).toHaveBeenCalledTimes(1);

    await answer({ success: false, error: "No" });

    await waitFor(() =>
      expect(textbox("Last name")).not.toHaveAttribute("readonly"),
    );
  });
});

describe("a new person in service mode", () => {
  it("is not saved when the question is cancelled, and the form stays as it was", async () => {
    const user = openForm({ serviceMode: true });
    await nameAndSave(user);

    await answerQuestion("Service mode", "Cancel");

    expect(commands.createPerson).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(textbox("Last name")).toHaveValue("Zielińska");
    await waitFor(() =>
      expect(textbox("Last name")).not.toHaveAttribute("readonly"),
    );
  });

  it("is saved with the confirmation for this organization", async () => {
    const user = openForm({ serviceMode: true });
    await nameAndSave(user);
    const question = await findQuestion("Service mode");
    expect(commands.createPerson).not.toHaveBeenCalled();

    await user.click(within(question).getByRole("button", { name: "Change" }));

    await waitFor(() => expect(commands.createPerson).toHaveBeenCalledTimes(1));
    expect(commands.createPerson.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});
