import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./contacts-ui-fixture")).routing,
);

import type { PersonCompany } from "../../contracts/person.types";
import { PersonCompanies } from "../person-companies";
import { PersonDetailsView } from "../person-details";
import {
  ANNA,
  COMPANY_ID,
  inContactsApp,
  OTHER_COMPANY_ID,
  shownLines,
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

describe("the data of a person that cannot be changed", () => {
  it("has each value under its name, and nothing to change", () => {
    const { container } = render(
      inContactsApp(<PersonDetailsView person={ANNA} />),
    );

    expect(shownLines(container)).toEqual([
      "Person",
      "First name",
      "Anna",
      "Last name",
      "Zielińska",
      "Email",
      "anna@mail.test",
      "Phone",
      "+48 600 300 400",
    ]);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("has a dash for what is missing", () => {
    const { container } = render(
      inContactsApp(
        <PersonDetailsView
          person={{
            firstName: "Anna",
            lastName: null,
            email: null,
            phone: null,
          }}
        />,
      ),
    );

    expect(shownLines(container)).toEqual([
      "Person",
      "First name",
      "Anna",
      "Last name",
      "–",
      "Email",
      "–",
      "Phone",
      "–",
    ]);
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
