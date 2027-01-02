import { screen, waitFor, within } from "@testing-library/react";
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
  savedContact,
} from "./add-contact-fixture";
import {
  chooseIn,
  commands,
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

describe("the dialog that adds the sender to contacts", () => {
  it("starts with what the sender typed", async () => {
    await openDialog();

    expect(dialog()).toHaveAccessibleName("Add to contacts");
    expect(textbox(FIRST_NAME)).toHaveValue("Anna");
    expect(textbox(LAST_NAME)).toHaveValue("Kowalska");
    expect(textbox(EMAIL)).toHaveValue("anna@example.com");
    expect(textbox(PHONE)).toHaveValue("+48 600 100 200");
    expect(commands.createContact).not.toHaveBeenCalled();
  });

  it.each([
    ["Anna Maria Kowalska", "Anna Maria", "Kowalska"],
    ["Madonna", "", "Madonna"],
    [null, "", ""],
  ])(
    "puts the last word of the name %s in the last name",
    async (name, firstName, lastName) => {
      await openDialog({ name });

      expect(textbox(FIRST_NAME)).toHaveValue(firstName);
      expect(textbox(LAST_NAME)).toHaveValue(lastName);
    },
  );

  it("has an empty phone when the sender gave none", async () => {
    await openDialog({ phone: null });

    expect(textbox(PHONE)).toHaveValue("");
  });

  it("is in the language of the page", async () => {
    await openDialog({}, { locale: "pl" });

    expect(dialog()).toHaveAccessibleName("Dodaj do kontaktów");
    expect(textbox(/^Imię/)).toHaveValue("Anna");
    expect(textbox(/^Nazwisko/)).toHaveValue("Kowalska");
    expect(radio("Dodaj nową: Northwind Traders")).toBeChecked();
  });

  it("closes with Escape and saves nothing", async () => {
    const user = await openDialog();

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.createContact).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("the company in the dialog", () => {
  it("is a new one at the start when the sender typed it", async () => {
    await openDialog();

    expect(within(dialog()).getAllByRole("radio")).toHaveLength(3);
    expect(radio(NEW_COMPANY)).toBeChecked();
    expect(radio(NO_COMPANY)).not.toBeChecked();
    expect(radio(EXISTING_COMPANY)).not.toBeChecked();
    expect(within(dialog()).queryByRole("combobox")).toBeNull();
  });

  it("is none at the start when the sender typed none, and a new one is not possible", async () => {
    await openDialog({ company: null });

    expect(within(dialog()).getAllByRole("radio")).toHaveLength(2);
    expect(radio(NO_COMPANY)).toBeChecked();
    expect(radio(EXISTING_COMPANY)).not.toBeChecked();
    expect(screen.queryByText(/^Add a new one/)).toBeNull();
  });
});

describe("adding the sender to contacts", () => {
  it("sends the person with the new company, and then the dialog closes", async () => {
    const user = await openDialog();

    await user.click(saveButton());

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.createContact).toHaveBeenCalledOnce();
    expect(savedContact()).toEqual({
      id: "0190a000-0000-7000-8000-000000000101",
      firstName: "Anna",
      lastName: "Kowalska",
      email: "anna@example.com",
      phone: "+48 600 100 200",
      company: { kind: "new", name: "Northwind Traders" },
    });
    expect(toast.success.mock.calls).toEqual([["Person added to contacts"]]);
    expect(toast.error).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledOnce();
    expect(commands.linkContact).not.toHaveBeenCalled();
  });

  it("sends the changed fields", async () => {
    const user = await openDialog();
    await retype(user, textbox(FIRST_NAME), "Ania");
    await retype(user, textbox(LAST_NAME), "Nowak");
    await retype(user, textbox(EMAIL), "ania@example.com");
    await retype(user, textbox(PHONE), "700");
    await user.click(radio(NO_COMPANY));

    await user.click(saveButton());

    await waitFor(() => expect(commands.createContact).toHaveBeenCalledOnce());
    expect(savedContact()).toEqual({
      id: "0190a000-0000-7000-8000-000000000101",
      firstName: "Ania",
      lastName: "Nowak",
      email: "ania@example.com",
      phone: "700",
      company: { kind: "none" },
    });
  });

  it("sends the person without a company and without what the sender did not give", async () => {
    const user = await openDialog({
      name: "Madonna",
      phone: null,
      company: null,
    });

    await user.click(saveButton());

    await waitFor(() => expect(commands.createContact).toHaveBeenCalledOnce());
    expect(savedContact()).toEqual({
      id: "0190a000-0000-7000-8000-000000000101",
      firstName: null,
      lastName: "Madonna",
      email: "anna@example.com",
      phone: null,
      company: { kind: "none" },
    });
  });

  it("sends the company chosen from contacts", async () => {
    const user = await openDialog();
    await user.click(radio(EXISTING_COMPANY));
    await chooseIn(user, companyField(), "Fabrikam");

    await user.click(saveButton());

    await waitFor(() => expect(commands.createContact).toHaveBeenCalledOnce());
    expect(savedContact()).toMatchObject({
      company: {
        kind: "existing",
        id: "0190a000-0000-7000-8000-000000000302",
      },
    });
  });

  it("does not send a chosen company after the choice of none", async () => {
    const user = await openDialog();
    await user.click(radio(EXISTING_COMPANY));
    await chooseIn(user, companyField(), "Fabrikam");
    await user.click(radio(NO_COMPANY));
    expect(within(dialog()).queryByRole("combobox")).toBeNull();

    await user.click(saveButton());

    await waitFor(() => expect(commands.createContact).toHaveBeenCalledOnce());
    expect(savedContact()).toMatchObject({ company: { kind: "none" } });
  });
});
