import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./contacts-ui-fixture")).routing,
);

import type { PersonCompany, PersonFields } from "../../contracts/person.types";
import { PersonCompanies } from "../person-companies";
import { PersonDetailsView } from "../person-details";
import {
  ANNA,
  COMPANY_ID,
  inContactsApp,
  OTHER_COMPANY_ID,
  shownLines,
  type Locale,
} from "./contacts-ui-fixture";

const NORTHWIND: PersonCompany = {
  id: COMPANY_ID,
  name: "Northwind Traders",
  jobTitle: "Accountant",
  isPrimary: true,
};

const CONTOSO: PersonCompany = {
  id: OTHER_COMPANY_ID,
  name: "Contoso",
  jobTitle: null,
  isPrimary: false,
};

function openCompanies(companies: PersonCompany[]) {
  render(inContactsApp(<PersonCompanies companies={companies} />));
  return within(screen.getByRole("region", { name: "Companies" }));
}

const AT_LIPOWA: PersonFields = {
  ...ANNA,
  street: "Lipowa 5",
  postalCode: "00-001",
  city: "Warszawa",
  country: "PL",
};

const ONLY_A_NAME: PersonFields = {
  firstName: "Anna",
  lastName: null,
  email: null,
  phone: null,
  street: null,
  postalCode: null,
  city: null,
  country: null,
};

function openDetails(person: PersonFields, locale: Locale = "en") {
  render(inContactsApp(<PersonDetailsView person={person} />, { locale }));
  const values = screen.getAllByRole("definition");
  return screen
    .getAllByRole("term")
    .map((name, index) => [name.textContent, shownLines(values[index]!)]);
}

function addressCell(): HTMLElement {
  const address = screen.getByText("Address", { selector: "dt" });
  return address.nextElementSibling as HTMLElement;
}

describe("the data of a person that cannot be changed", () => {
  it("has each value under its name, and nothing to change", () => {
    const rows = openDetails(AT_LIPOWA);

    expect(Object.fromEntries(rows)).toEqual({
      "First name": ["Anna"],
      "Last name": ["Zielińska"],
      Email: ["anna@mail.test"],
      Phone: ["+48 600 300 400"],
      Address: ["Lipowa 5", "00-001 Warszawa", "Poland"],
    });
    expect(rows).toHaveLength(5);
    expect(screen.getByRole("region", { name: "Person" })).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("has a dash for what is missing", () => {
    expect(Object.fromEntries(openDetails(ONLY_A_NAME))).toEqual({
      "First name": ["Anna"],
      "Last name": ["–"],
      Email: ["–"],
      Phone: ["–"],
      Address: ["–"],
    });
  });

  it("has the address in the language of the page", () => {
    expect(Object.fromEntries(openDetails(AT_LIPOWA, "pl"))).toMatchObject({
      Adres: ["Lipowa 5", "00-001 Warszawa", "Polska"],
    });
  });

  it.each([
    [{ street: "Lipowa 5" }, "Lipowa 5"],
    [{ postalCode: "00-001" }, "00-001"],
    [{ city: "Warszawa" }, "Warszawa"],
    [{ country: "PL" }, "Poland"],
    [{ street: "Lipowa 5", country: "PL" }, "Lipowa 5\nPoland"],
    [{ street: "Lipowa 5", city: "Warszawa" }, "Lipowa 5\nWarszawa"],
    [{ postalCode: "00-001", country: "PL" }, "00-001\nPoland"],
  ])("has no empty line or space for the address %j", (address, text) => {
    openDetails({ ...ONLY_A_NAME, ...address });

    expect(addressCell().textContent).toBe(text);
  });

  it("keeps the line breaks of the address on the screen", () => {
    openDetails(AT_LIPOWA);

    expect(addressCell().textContent).toBe("Lipowa 5\n00-001 Warszawa\nPoland");
    expect(addressCell()).toHaveClass("whitespace-pre-line");
  });

  it("shows an address that looks like HTML as text", () => {
    openDetails({ ...ONLY_A_NAME, street: "<b>Long</b>" });

    expect(addressCell().textContent).toBe("<b>Long</b>");
  });
});

describe("the companies of a person", () => {
  it("are links with the job title, and only the right one has the badge", () => {
    const companies = openCompanies([NORTHWIND, CONTOSO]);

    const [northwind, contoso] = companies.getAllByRole("listitem");
    expect(shownLines(northwind!)).toEqual([
      "Northwind Traders",
      "Main person",
      "Accountant",
    ]);
    expect(shownLines(contoso!)).toEqual(["Contoso"]);
    expect(
      companies.getByRole("link", { name: "Northwind Traders" }),
    ).toHaveAttribute(
      "href",
      "/contacts/companies/0190a000-0000-7000-8000-000000000001",
    );
    expect(companies.getByRole("link", { name: "Contoso" })).toHaveAttribute(
      "href",
      "/contacts/companies/0190a000-0000-7000-8000-000000000002",
    );
    expect(
      companies.queryByText("This person is not linked to any company."),
    ).toBeNull();
  });

  it("have a text instead of a list when there are none", () => {
    const companies = openCompanies([]);

    expect(
      companies.getByText("This person is not linked to any company."),
    ).toBeVisible();
    expect(companies.queryByRole("list")).toBeNull();
  });
});
