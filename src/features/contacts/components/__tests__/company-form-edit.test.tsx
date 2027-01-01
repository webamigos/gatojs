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
vi.mock("../../services/commands/create-company-command", async () => ({
  createCompanyCommand: (await import("./contacts-ui-fixture")).commands.create,
}));
vi.mock("../../services/commands/update-company-command", async () => ({
  updateCompanyCommand: (await import("./contacts-ui-fixture")).commands.update,
}));

import { answerQuestion } from "@/test/confirm-dialog";
import type { CompanyDetails } from "../../contracts/company.types";
import { CompanyForm } from "../company-form";
import {
  answerLater,
  button,
  combobox,
  commands,
  FORMER_ID,
  GROUPS,
  inContactsApp,
  NORTHWIND,
  ONLY_A_NAME,
  OWNERS,
  page,
  prepareBrowser,
  refresh,
  resetContactsUi,
  textbox,
  toast,
} from "./contacts-ui-fixture";

const OLD_VERSION = "2027-03-01T10:00:00.123Z";
const NEW_VERSION = "2027-03-01T10:05:00.000Z";

const IN_GDYNIA: CompanyDetails = {
  ...NORTHWIND,
  city: "Gdynia",
  version: NEW_VERSION,
};
const IN_SOPOT: CompanyDetails = {
  ...NORTHWIND,
  city: "Sopot",
  version: NEW_VERSION,
};

const CHANGED_TEXT =
  "Somebody saved this record first. Your changes are not saved.";
const CHANGED = {
  success: false,
  code: "core.record-changed",
  error: CHANGED_TEXT,
};

let inDatabase: CompanyDetails;

function openForm({ serviceMode = false } = {}) {
  const shown = () =>
    inContactsApp(
      <CompanyForm company={inDatabase} owners={OWNERS} groups={GROUPS} />,
      { serviceMode },
    );
  const { rerender } = render(shown());
  page.refresh = () => rerender(shown());
  return userEvent.setup();
}

type User = ReturnType<typeof openForm>;

async function typeCity(user: User, city: string) {
  await user.clear(textbox("City"));
  await user.type(textbox("City"), city);
}

async function saveCity(user: User, city: string) {
  await typeCity(user, city);
  await user.click(button("Save"));
}

async function refusedBecauseOfGdynia(): Promise<User> {
  const user = openForm();
  inDatabase = IN_GDYNIA;
  commands.update.mockResolvedValue(CHANGED);
  await saveCity(user, "Sopot");
  await screen.findByRole("alert");
  return user;
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  inDatabase = NORTHWIND;
});

describe("the form of a saved company", () => {
  it("shows the saved values", () => {
    openForm();

    expect(textbox(/^Name/)).toHaveValue("Northwind Traders");
    expect(textbox("Tax number or another number")).toHaveValue("ABC/1");
    expect(combobox("Country")).toHaveValue("Poland");
    expect(combobox("Group")).toHaveValue("Partners");
    expect(combobox("Owner")).toHaveValue("Marta Nowak");
    expect(textbox("Street and number")).toHaveValue("Długa 1");
    expect(textbox("Postal code")).toHaveValue("80-001");
    expect(textbox("City")).toHaveValue("Gdańsk");
    expect(textbox("Email")).toHaveValue("office@mail.test");
    expect(textbox("Phone")).toHaveValue("+48 600 100 200");
    expect(textbox("Website")).toHaveValue("https://northwind.example");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows empty fields for what the company does not have", () => {
    inDatabase = ONLY_A_NAME;
    openForm();

    expect(textbox(/^Name/)).toHaveValue("Northwind Traders");
    expect(textbox("City")).toHaveValue("");
    expect(combobox("Group")).toHaveValue("");
    expect(combobox("Owner")).toHaveValue("");
  });

  it("sends the id and the version with the values, and refreshes the page", async () => {
    const user = openForm();

    await saveCity(user, "Gdynia");

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(commands.update.mock.calls.map(([input]) => input)).toEqual([
      {
        id: "0190a000-0000-7000-8000-000000000001",
        version: "2027-03-01T10:00:00.123Z",
        name: "Northwind Traders",
        identifierType: "other",
        identifierValue: "ABC/1",
        country: "PL",
        ownerId: "0190a000-0000-7000-8000-0000000000b1",
        groupId: "0190a000-0000-7000-8000-0000000000d1",
        street: "Długa 1",
        postalCode: "80-001",
        city: "Gdynia",
        email: "office@mail.test",
        phone: "+48 600 100 200",
        website: "https://northwind.example",
      },
    ]);
    expect(commands.create).not.toHaveBeenCalled();
    expect(toast.success.mock.calls).toEqual([["Company saved"]]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sends the next save with the version that came after its own save", async () => {
    const user = openForm();
    commands.update.mockImplementationOnce(async () => {
      inDatabase = IN_GDYNIA;
      return { success: true };
    });
    await saveCity(user, "Gdynia");
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(textbox("City")).not.toHaveAttribute("readonly"),
    );
    expect(textbox("City")).toHaveValue("Gdynia");

    await saveCity(user, "Sopot");

    await waitFor(() => expect(commands.update).toHaveBeenCalledTimes(2));
    expect(commands.update.mock.calls[1]?.[0]).toMatchObject({
      city: "Sopot",
      version: "2027-03-01T10:05:00.000Z",
    });
  });

  it("names a group that is missing from the list of groups", () => {
    inDatabase = {
      ...NORTHWIND,
      groupId: FORMER_ID,
      group: { value: FORMER_ID, label: "Former Group" },
    };
    openForm();

    expect(combobox("Group")).toHaveValue("Former Group");
  });

  it("sends no group after the group is cleared", async () => {
    inDatabase = { ...NORTHWIND, ownerId: null, owner: null, country: null };
    const user = openForm();

    await user.click(button("Clear"));
    await user.click(button("Save"));

    await waitFor(() => expect(commands.update).toHaveBeenCalledTimes(1));
    expect(commands.update.mock.calls[0]?.[0]).toMatchObject({ groupId: null });
  });

  it("does not send a wrong value", async () => {
    const user = openForm();

    await user.clear(textbox(/^Name/));
    await user.click(button("Save"));

    expect(
      await screen.findByText("Enter a name of up to 200 characters"),
    ).toBeInTheDocument();
    expect(commands.update).not.toHaveBeenCalled();
  });

  it("shows another refusal as a message, without the notice and with the values", async () => {
    commands.update.mockResolvedValue({
      success: false,
      code: "core.denied",
      error: "You do not have permission",
    });
    const user = openForm();

    await saveCity(user, "Sopot");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([["You do not have permission"]]),
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(textbox("City")).toHaveValue("Sopot");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("tells about a lost connection and keeps the values", async () => {
    commands.update.mockRejectedValue(new Error("offline"));
    const user = openForm();

    await saveCity(user, "Sopot");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    expect(textbox("City")).toHaveValue("Sopot");
  });

  it("cannot be changed while it is saved", async () => {
    const answer = answerLater(commands.update);
    const user = openForm();
    await saveCity(user, "Sopot");
    await waitFor(() => expect(commands.update).toHaveBeenCalledTimes(1));

    for (const field of [
      ...screen.getAllByRole("textbox"),
      ...screen.getAllByRole("combobox"),
    ]) {
      expect(field).toHaveAttribute("readonly");
    }
    await user.click(button("Save"));
    expect(commands.update).toHaveBeenCalledTimes(1);

    await answer(CHANGED);

    await waitFor(() =>
      expect(textbox("City")).not.toHaveAttribute("readonly"),
    );
  });

  it("is not saved in service mode when the question is cancelled", async () => {
    const user = openForm({ serviceMode: true });
    await saveCity(user, "Sopot");

    await answerQuestion("Service mode", "Cancel");

    expect(commands.update).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(textbox("City")).toHaveValue("Sopot");
  });
});

describe("a company that somebody else saved first", () => {
  it("shows the notice and keeps what was typed", async () => {
    await refusedBecauseOfGdynia();

    expect(screen.getByRole("alert")).toHaveTextContent(CHANGED_TEXT);
    expect(textbox("City")).toHaveValue("Sopot");
    expect(refresh).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("shows the fresh values after the button of the notice, and saves with their version", async () => {
    const user = await refusedBecauseOfGdynia();

    await user.click(button("Load the current version"));

    await waitFor(() => expect(textbox("City")).toHaveValue("Gdynia"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());

    commands.update.mockResolvedValue({ success: true });
    await saveCity(user, "Sopot");

    await waitFor(() => expect(commands.update).toHaveBeenCalledTimes(2));
    expect(commands.update.mock.calls[1]?.[0]).toMatchObject({
      city: "Sopot",
      version: "2027-03-01T10:05:00.000Z",
    });
  });

  it("keeps what was typed when a newer version comes with a refresh that nobody asked for", async () => {
    const user = openForm();
    await typeCity(user, "Hel");

    inDatabase = IN_SOPOT;
    act(() => page.refresh());

    expect(textbox("City")).toHaveValue("Hel");
    commands.update.mockResolvedValue(CHANGED);
    await user.click(button("Save"));

    await waitFor(() => expect(commands.update).toHaveBeenCalledTimes(1));
    expect(commands.update.mock.calls[0]?.[0]).toMatchObject({
      city: "Hel",
      version: OLD_VERSION,
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(CHANGED_TEXT);
    expect(textbox("City")).toHaveValue("Hel");
  });
});

describe("a company whose owner left the organization", () => {
  it("still shows the owner by name and sends the same owner", async () => {
    inDatabase = {
      ...NORTHWIND,
      ownerId: FORMER_ID,
      owner: { value: FORMER_ID, label: "Former Person" },
    };
    const user = openForm();
    expect(combobox("Owner")).toHaveValue("Former Person");

    await saveCity(user, "Sopot");

    await waitFor(() => expect(commands.update).toHaveBeenCalledTimes(1));
    expect(commands.update.mock.calls[0]?.[0]).toMatchObject({
      ownerId: "0190a000-0000-7000-8000-0000000000b3",
    });
  });
});
