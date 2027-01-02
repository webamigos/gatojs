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

import type { PersonDetails } from "../../contracts/person.types";
import { PersonForm } from "../person-form";
import {
  ANNA,
  answerLater,
  button,
  combobox,
  commands,
  inContactsApp,
  navigate,
  page,
  PIOTR_ID,
  prepareBrowser,
  refresh,
  resetContactsUi,
  textbox,
  toast,
  type Locale,
} from "./contacts-ui-fixture";

const AT_LIPOWA: PersonDetails = {
  ...ANNA,
  street: "Lipowa 5",
  postalCode: "00-001",
  city: "Warszawa",
  country: "PL",
};

let inDatabase: PersonDetails | undefined;

function openForm(person?: PersonDetails, locale: Locale = "en") {
  inDatabase = person;
  const shown = () =>
    inContactsApp(<PersonForm person={inDatabase} />, { locale });
  const { rerender } = render(shown());
  page.refresh = () => rerender(shown());
  return userEvent.setup();
}

type User = ReturnType<typeof openForm>;

async function choose(user: User, label: string, name: string) {
  await user.clear(combobox(label));
  await user.type(combobox(label), name);
  await user.click(await screen.findByRole("option", { name }));
}

async function paste(user: User, label: string, text: string) {
  await user.clear(textbox(label));
  await user.click(textbox(label));
  await user.paste(text);
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  commands.createPerson.mockResolvedValue({
    success: true,
    data: { id: PIOTR_ID },
  });
});

describe("the address in the form of a person", () => {
  it("is a section of its own with four fields that are not required", () => {
    openForm();

    const address = within(screen.getByRole("region", { name: "Address" }));
    expect(address.getAllByRole("textbox")).toHaveLength(3);
    for (const label of ["Street and number", "Postal code", "City"]) {
      expect(address.getByRole("textbox", { name: label })).toHaveValue("");
      expect(address.getByRole("textbox", { name: label })).not.toBeRequired();
    }
    expect(address.getByRole("combobox", { name: "Country" })).toHaveValue("");
    expect(
      address.getByRole("combobox", { name: "Country" }),
    ).not.toBeRequired();
  });

  it.each([
    [
      "en",
      ["Last name", "Street and number", "Postal code", "City", "Country"],
      "Poland",
      "Save",
    ],
    [
      "pl",
      ["Nazwisko", "Ulica i numer", "Kod pocztowy", "Miasto", "Kraj"],
      "Polska",
      "Zapisz",
    ],
  ] as const)(
    "in %s is sent for a new person with the code of the country",
    async (locale, [name, street, postalCode, city, country], poland, save) => {
      const user = openForm(undefined, locale);
      await user.type(textbox(name), "Nowak");
      await user.type(textbox(street), "Lipowa 5");
      await user.type(textbox(postalCode), "00-001");
      await user.type(textbox(city), "Warszawa");
      await choose(user, country, poland);

      await user.click(button(save));

      await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
      expect(commands.createPerson.mock.calls).toEqual([
        [
          {
            firstName: "",
            lastName: "Nowak",
            email: "",
            phone: "",
            street: "Lipowa 5",
            postalCode: "00-001",
            city: "Warszawa",
            country: "PL",
          },
        ],
      ]);
    },
  );

  it("shows what is saved, and sends all eight fields after one change", async () => {
    const user = openForm(AT_LIPOWA);
    expect(textbox("Street and number")).toHaveValue("Lipowa 5");
    expect(textbox("Postal code")).toHaveValue("00-001");
    expect(textbox("City")).toHaveValue("Warszawa");
    expect(combobox("Country")).toHaveValue("Poland");

    await paste(user, "City", "Sopot");
    await user.click(button("Save"));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(commands.updatePerson.mock.calls).toEqual([
      [
        {
          id: "0190a000-0000-7000-8000-0000000000e1",
          version: "2027-03-02T09:00:00.456Z",
          firstName: "Anna",
          lastName: "Zielińska",
          email: "anna@mail.test",
          phone: "+48 600 300 400",
          street: "Lipowa 5",
          postalCode: "00-001",
          city: "Sopot",
          country: "PL",
        },
      ],
    ]);
  });

  it("can be emptied", async () => {
    const user = openForm(AT_LIPOWA);
    for (const label of ["Street and number", "Postal code", "City"]) {
      await user.clear(textbox(label));
    }
    await user.click(button("Clear"));

    await user.click(button("Save"));

    await waitFor(() => expect(commands.updatePerson).toHaveBeenCalledTimes(1));
    expect(commands.updatePerson.mock.calls[0]?.[0]).toMatchObject({
      street: "",
      postalCode: "",
      city: "",
      country: "",
    });
  });
});

describe("a wrong address in the form of a person", () => {
  it.each([
    ["Street and number", 200, "Enter up to 200 characters"],
    ["Postal code", 20, "Enter up to 20 characters"],
    ["City", 100, "Enter up to 100 characters"],
  ])(
    "is explained at the field %s over %i characters, and can be corrected",
    async (label, max, problem) => {
      const user = openForm(AT_LIPOWA);
      await paste(user, label, "x".repeat(max + 1));

      await user.click(button("Save"));

      await waitFor(() =>
        expect(textbox(label)).toHaveAccessibleDescription(problem),
      );
      expect(textbox(label)).toHaveAttribute("aria-invalid", "true");
      expect(textbox("Last name")).not.toHaveAttribute("aria-invalid", "true");
      expect(commands.updatePerson).not.toHaveBeenCalled();

      await paste(user, label, "x".repeat(max));
      await user.click(button("Save"));

      await waitFor(() =>
        expect(commands.updatePerson).toHaveBeenCalledTimes(1),
      );
      expect(screen.queryByText(problem)).toBeNull();
    },
  );

  it("of a new person is not sent", async () => {
    const user = openForm();
    await user.type(textbox("Last name"), "Nowak");
    await paste(user, "Street and number", "x".repeat(201));

    await user.click(button("Save"));

    await screen.findByText("Enter up to 200 characters");
    expect(commands.createPerson).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("the address while the person is saved", () => {
  it("cannot be changed, and stays as typed after a refusal", async () => {
    const answer = answerLater(commands.updatePerson);
    const user = openForm(AT_LIPOWA);
    await paste(user, "City", "Sopot");
    await user.click(button("Save"));
    await waitFor(() => expect(commands.updatePerson).toHaveBeenCalledTimes(1));

    for (const label of ["Street and number", "Postal code", "City"]) {
      expect(textbox(label)).toHaveAttribute("readonly");
    }
    expect(combobox("Country")).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();

    await answer({ success: false, error: "No" });

    await waitFor(() =>
      expect(textbox("City")).not.toHaveAttribute("readonly"),
    );
    expect(textbox("City")).toHaveValue("Sopot");
    expect(combobox("Country")).toHaveValue("Poland");
    expect(toast.error.mock.calls).toEqual([["No"]]);
  });

  it("is the fresh one after the current version is loaded", async () => {
    const user = openForm(AT_LIPOWA);
    inDatabase = {
      ...AT_LIPOWA,
      city: "Gdynia",
      country: "DE",
      version: "2027-03-02T09:05:00.000Z",
    };
    commands.updatePerson.mockResolvedValue({
      success: false,
      code: "core.record-changed",
      error: "Somebody saved this record first. Your changes are not saved.",
    });
    await paste(user, "City", "Sopot");
    await user.click(button("Save"));
    await screen.findByRole("alert");

    await user.click(button("Load the current version"));

    await waitFor(() => expect(textbox("City")).toHaveValue("Gdynia"));
    expect(combobox("Country")).toHaveValue("Germany");
  });
});
