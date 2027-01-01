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
vi.mock("../../services/commands/create-company-command", async () => ({
  createCompanyCommand: (await import("./contacts-ui-fixture")).commands.create,
}));
vi.mock("../../services/commands/update-company-command", async () => ({
  updateCompanyCommand: (await import("./contacts-ui-fixture")).commands.update,
}));

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import { CompanyForm } from "../company-form";
import {
  answerLater,
  button,
  combobox,
  commands,
  GROUPS,
  inContactsApp,
  navigate,
  OWNERS,
  prepareBrowser,
  resetContactsUi,
  textbox,
  toast,
} from "./contacts-ui-fixture";

const NEW_ID = "0190a000-0000-7000-8000-000000000009";

function openForm({ serviceMode = false } = {}) {
  render(
    inContactsApp(<CompanyForm owners={OWNERS} groups={GROUPS} />, {
      serviceMode,
    }),
  );
  return userEvent.setup();
}

type User = ReturnType<typeof openForm>;

async function choose(user: User, field: string, option: string) {
  await user.type(combobox(field), option);
  await user.click(await screen.findByRole("option", { name: option }));
}

async function nameAndSave(user: User) {
  await user.type(textbox(/^Name/), "Northwind Traders");
  await user.click(button("Save"));
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  commands.create.mockResolvedValue({ success: true, data: { id: NEW_ID } });
});

describe("the form of a new company", () => {
  it("has a labelled, empty field for everything, and only the name is required", () => {
    openForm();

    expect(textbox(/^Name/)).toBeRequired();
    for (const label of [
      "Tax number or another number",
      "Street and number",
      "Postal code",
      "City",
      "Email",
      "Phone",
      "Website",
    ]) {
      expect(textbox(label)).toHaveValue("");
      expect(textbox(label)).not.toBeRequired();
    }
    for (const label of ["Country", "Group", "Owner"]) {
      expect(combobox(label)).toHaveValue("");
      expect(combobox(label)).not.toBeRequired();
    }
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("has a way back to the list", () => {
    openForm();

    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute(
      "href",
      "/contacts/companies",
    );
  });

  it("sends everything that was typed once, tells about it and opens the company", async () => {
    const user = openForm();
    await user.type(textbox(/^Name/), "Northwind Traders");
    await user.type(textbox("Tax number or another number"), "ABC/1");
    await choose(user, "Country", "Poland");
    await choose(user, "Group", "Partners");
    await choose(user, "Owner", "Marta Nowak");
    await user.type(textbox("Street and number"), "Długa 1");
    await user.type(textbox("Postal code"), "80-001");
    await user.type(textbox("City"), "Gdańsk");
    await user.type(textbox("Email"), "office@mail.test");
    await user.type(textbox("Phone"), "+48 600 100 200");
    await user.type(textbox("Website"), "https://northwind.example");

    await user.click(button("Save"));

    await waitFor(() =>
      expect(navigate.mock.calls).toEqual([
        ["/contacts/companies/0190a000-0000-7000-8000-000000000009"],
      ]),
    );
    expect(commands.create.mock.calls.map(([input]) => input)).toEqual([
      {
        name: "Northwind Traders",
        identifierType: "other",
        identifierValue: "ABC/1",
        country: "PL",
        ownerId: "0190a000-0000-7000-8000-0000000000b1",
        groupId: "0190a000-0000-7000-8000-0000000000d1",
        street: "Długa 1",
        postalCode: "80-001",
        city: "Gdańsk",
        email: "office@mail.test",
        phone: "+48 600 100 200",
        website: "https://northwind.example",
      },
    ]);
    expect(toast.success.mock.calls).toEqual([["Company added"]]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("needs only a name, and sends no number, no owner and no group then", async () => {
    const user = openForm();

    await nameAndSave(user);

    await waitFor(() => expect(commands.create).toHaveBeenCalledTimes(1));
    expect(commands.create.mock.calls[0]?.[0]).toMatchObject({
      name: "Northwind Traders",
      identifierType: null,
      identifierValue: null,
      ownerId: null,
      groupId: null,
    });
  });
});

describe("wrong values in the form of a new company", () => {
  async function saveWrongValues(): Promise<User> {
    const user = openForm();
    await user.type(textbox("Email"), "x");
    await user.type(textbox("Website"), "javascript:alert(1)");
    await user.click(button("Save"));
    await screen.findByText("Enter a name of up to 200 characters");
    return user;
  }

  it("are explained at their fields, and nothing is sent", async () => {
    await saveWrongValues();

    for (const [label, text] of [
      [/^Name/, "Enter a name of up to 200 characters"],
      ["Email", "Enter an email such as office@example.com"],
      ["Website", "Enter an address such as example.com"],
    ] as const) {
      expect(screen.getByText(text)).toBeInTheDocument();
      expect(textbox(label)).toHaveAttribute("aria-invalid", "true");
      expect(textbox(label)).toHaveAccessibleDescription(text);
    }
    expect(textbox("Email")).toHaveValue("x");
    expect(textbox("Website")).toHaveValue("javascript:alert(1)");
    expect(commands.create).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("do not mark the good fields", async () => {
    await saveWrongValues();

    expect(textbox("City")).not.toHaveAttribute("aria-invalid", "true");
    expect(textbox("City")).not.toHaveAccessibleDescription();
    expect(combobox("Country")).not.toHaveAttribute("aria-invalid", "true");
  });

  it("can be corrected and sent", async () => {
    const user = await saveWrongValues();

    await user.type(textbox(/^Name/), "Northwind Traders");
    await user.clear(textbox("Email"));
    await user.clear(textbox("Website"));
    await user.click(button("Save"));

    await waitFor(() => expect(commands.create).toHaveBeenCalledTimes(1));
    expect(
      screen.queryByText("Enter a name of up to 200 characters"),
    ).toBeNull();
    expect(textbox("Email")).not.toHaveAttribute("aria-invalid", "true");
  });
});

describe("a new company that is not saved", () => {
  it("shows the reason of the refusal and keeps the values", async () => {
    commands.create.mockResolvedValue({
      success: false,
      code: "contacts.owner-not-member",
      error: "This person does not belong to the organization",
    });
    const user = openForm();

    await nameAndSave(user);

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["This person does not belong to the organization"],
      ]),
    );
    expect(textbox(/^Name/)).toHaveValue("Northwind Traders");
    expect(toast.success).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("tells about a lost connection, keeps the values and can be sent again", async () => {
    commands.create.mockRejectedValueOnce(new Error("offline"));
    const user = openForm();

    await nameAndSave(user);

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    expect(textbox(/^Name/)).toHaveValue("Northwind Traders");
    expect(navigate).not.toHaveBeenCalled();

    await user.click(button("Save"));

    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
  });
});

describe("the form of a new company while it is saved", () => {
  it("cannot be changed or sent for the second time", async () => {
    const answer = answerLater(commands.create);
    const user = openForm();
    await nameAndSave(user);
    await waitFor(() => expect(commands.create).toHaveBeenCalledTimes(1));

    for (const field of [
      ...screen.getAllByRole("textbox"),
      ...screen.getAllByRole("combobox"),
    ]) {
      expect(field).toHaveAttribute("readonly");
    }
    await user.click(button("Save"));
    await user.type(textbox(/^Name/), " again{Enter}");

    expect(textbox(/^Name/)).toHaveValue("Northwind Traders");
    expect(commands.create).toHaveBeenCalledTimes(1);

    await answer({ success: false, error: "No" });

    await waitFor(() =>
      expect(textbox(/^Name/)).not.toHaveAttribute("readonly"),
    );
  });
});

describe("a new company in service mode", () => {
  it("is not saved when the question is cancelled, and the form stays as it was", async () => {
    const user = openForm({ serviceMode: true });
    await nameAndSave(user);

    await answerQuestion("Service mode", "Cancel");

    expect(commands.create).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(textbox(/^Name/)).toHaveValue("Northwind Traders");
    await waitFor(() =>
      expect(textbox(/^Name/)).not.toHaveAttribute("readonly"),
    );
  });

  it("is saved with the confirmation for this organization", async () => {
    const user = openForm({ serviceMode: true });
    await nameAndSave(user);
    const question = await findQuestion("Service mode");
    expect(commands.create).not.toHaveBeenCalled();

    await user.click(within(question).getByRole("button", { name: "Change" }));

    await waitFor(() => expect(commands.create).toHaveBeenCalledTimes(1));
    expect(commands.create.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});
