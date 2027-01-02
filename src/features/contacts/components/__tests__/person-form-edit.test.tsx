import { act, render, screen, waitFor } from "@testing-library/react";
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

import { answerQuestion } from "@/test/confirm-dialog";
import type { PersonDetails } from "../../contracts/person.types";
import { PersonForm } from "../person-form";
import {
  ANNA,
  button,
  commands,
  inContactsApp,
  navigate,
  page,
  prepareBrowser,
  refresh,
  resetContactsUi,
  textbox,
  toast,
} from "./contacts-ui-fixture";

const NEW_VERSION = "2027-03-02T09:05:00.000Z";

const SAVED_ELSEWHERE: PersonDetails = {
  ...ANNA,
  lastName: "Elsewhere",
  version: NEW_VERSION,
};

const CHANGED_TEXT =
  "Somebody saved this record first. Your changes are not saved.";
const CHANGED = {
  success: false,
  code: "core.record-changed",
  error: CHANGED_TEXT,
};

let inDatabase: PersonDetails;

function openForm({ serviceMode = false } = {}) {
  const shown = () =>
    inContactsApp(<PersonForm person={inDatabase} />, { serviceMode });
  const { rerender } = render(shown());
  page.refresh = () => rerender(shown());
  return userEvent.setup();
}

type User = ReturnType<typeof openForm>;

async function typeLastName(user: User, name: string) {
  await user.clear(textbox("Last name"));
  await user.type(textbox("Last name"), name);
}

async function saveLastName(user: User, name: string) {
  await typeLastName(user, name);
  await user.click(button("Save"));
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  inDatabase = ANNA;
});

describe("the form of a saved person", () => {
  it("shows the saved values, without a way to cancel", () => {
    openForm();

    expect(textbox("First name")).toHaveValue("Anna");
    expect(textbox("Last name")).toHaveValue("Zielińska");
    expect(textbox("Email")).toHaveValue("anna@mail.test");
    expect(textbox("Phone")).toHaveValue("+48 600 300 400");
    expect(screen.queryByRole("link", { name: "Cancel" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows empty fields for what the person does not have", () => {
    inDatabase = { ...ANNA, lastName: null, email: null, phone: null };
    openForm();

    expect(textbox("First name")).toHaveValue("Anna");
    for (const label of ["Last name", "Email", "Phone"]) {
      expect(textbox(label)).toHaveValue("");
    }
  });

  it("sends the id and the version with the values, and stays on the page", async () => {
    const user = openForm();

    await saveLastName(user, "Kowalska");

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(commands.updatePerson.mock.calls).toEqual([
      [
        {
          id: "0190a000-0000-7000-8000-0000000000e1",
          version: "2027-03-02T09:00:00.456Z",
          firstName: "Anna",
          lastName: "Kowalska",
          email: "anna@mail.test",
          phone: "+48 600 300 400",
          street: "",
          postalCode: "",
          city: "",
          country: "",
        },
      ],
    ]);
    expect(commands.createPerson).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(toast.success.mock.calls).toEqual([["Person saved"]]);
  });

  it("sends the next save with the version that came after its own save", async () => {
    const user = openForm();
    commands.updatePerson.mockImplementationOnce(async () => {
      inDatabase = { ...ANNA, lastName: "Kowalska", version: NEW_VERSION };
      return { success: true };
    });
    await saveLastName(user, "Kowalska");
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(textbox("Last name")).not.toHaveAttribute("readonly"),
    );

    await saveLastName(user, "Nowak");

    await waitFor(() => expect(commands.updatePerson).toHaveBeenCalledTimes(2));
    expect(commands.updatePerson.mock.calls[1]?.[0]).toMatchObject({
      lastName: "Nowak",
      version: "2027-03-02T09:05:00.000Z",
    });
  });

  it("does not send a person whose both names were removed", async () => {
    const user = openForm();

    await user.clear(textbox("First name"));
    await user.clear(textbox("Last name"));
    await user.click(button("Save"));

    await waitFor(() =>
      expect(textbox("Last name")).toHaveAccessibleDescription(
        "Enter a first name or a last name, up to 100 characters",
      ),
    );
    expect(commands.updatePerson).not.toHaveBeenCalled();
  });

  it("shows another refusal as a message, without the notice and with the values", async () => {
    commands.updatePerson.mockResolvedValue({
      success: false,
      code: "contacts.person-erased",
      error: "The data of this person was removed",
    });
    const user = openForm();

    await saveLastName(user, "Nowak");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["The data of this person was removed"],
      ]),
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(textbox("Last name")).toHaveValue("Nowak");
    expect(refresh).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("tells about a lost connection and keeps the values", async () => {
    commands.updatePerson.mockRejectedValue(new Error("offline"));
    const user = openForm();

    await saveLastName(user, "Nowak");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    expect(textbox("Last name")).toHaveValue("Nowak");
  });

  it("is not saved in service mode when the question is cancelled", async () => {
    const user = openForm({ serviceMode: true });
    await saveLastName(user, "Nowak");

    await answerQuestion("Service mode", "Cancel");

    expect(commands.updatePerson).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(textbox("Last name")).toHaveValue("Nowak");
  });
});

describe("a person that somebody else saved first", () => {
  async function refused(): Promise<User> {
    const user = openForm();
    inDatabase = SAVED_ELSEWHERE;
    commands.updatePerson.mockResolvedValue(CHANGED);
    await saveLastName(user, "Nowak");
    await screen.findByRole("alert");
    return user;
  }

  it("shows the notice only, and keeps what was typed", async () => {
    await refused();

    expect(screen.getByRole("alert")).toHaveTextContent(CHANGED_TEXT);
    expect(textbox("Last name")).toHaveValue("Nowak");
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows the fresh values after the button of the notice, and saves with their version", async () => {
    const user = await refused();

    await user.click(button("Load the current version"));

    await waitFor(() => expect(textbox("Last name")).toHaveValue("Elsewhere"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());

    commands.updatePerson.mockResolvedValue({ success: true });
    await saveLastName(user, "Nowak");

    await waitFor(() => expect(commands.updatePerson).toHaveBeenCalledTimes(2));
    expect(commands.updatePerson.mock.calls[1]?.[0]).toMatchObject({
      lastName: "Nowak",
      version: "2027-03-02T09:05:00.000Z",
    });
  });

  it("keeps what was typed when a newer version comes with a refresh that nobody asked for", async () => {
    const user = openForm();
    await typeLastName(user, "Nowak");

    inDatabase = SAVED_ELSEWHERE;
    act(() => page.refresh());

    expect(textbox("Last name")).toHaveValue("Nowak");
    commands.updatePerson.mockResolvedValue(CHANGED);
    await user.click(button("Save"));

    await waitFor(() => expect(commands.updatePerson).toHaveBeenCalledTimes(1));
    expect(commands.updatePerson.mock.calls[0]?.[0]).toMatchObject({
      lastName: "Nowak",
      version: "2027-03-02T09:00:00.456Z",
    });
  });
});
