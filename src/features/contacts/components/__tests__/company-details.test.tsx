import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { CompanyDetails } from "../../contracts/company.types";
import { CompanyDetailsView } from "../company-details";
import {
  inContactsApp,
  NORTHWIND,
  ONLY_A_NAME,
  shownLines,
  type Locale,
} from "./contacts-ui-fixture";

function openDetails(company: CompanyDetails, locale: Locale = "en"): string[] {
  const { container } = render(
    inContactsApp(<CompanyDetailsView company={company} />, { locale }),
  );
  return shownLines(container);
}

function valueAfter(lines: string[], label: string): string | undefined {
  const position = lines.findIndex((line) => line.startsWith(label));
  return position === -1 ? undefined : lines[position + 1];
}

describe("the data of a company that cannot be changed", () => {
  it("has the number, the group, the owner, the email and the phone next to their names", () => {
    const lines = openDetails(NORTHWIND);

    expect(valueAfter(lines, "Tax number")).toBe("ABC/1");
    expect(valueAfter(lines, "Group")).toBe("Partners");
    expect(valueAfter(lines, "Owner")).toBe("Marta Nowak");
    expect(valueAfter(lines, "Email")).toBe("office@mail.test");
    expect(valueAfter(lines, "Phone")).toBe("+48 600 100 200");
    expect(lines).not.toContain("–");
  });

  it("has no field to type in and no button", () => {
    openDetails(NORTHWIND);

    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("has the address on lines: the street, then the postal code with the city", () => {
    const lines = openDetails(NORTHWIND);

    const street = lines.indexOf("Długa 1");
    expect(street).toBeGreaterThan(-1);
    expect(lines[street + 1]).toBe("80-001 Gdańsk");
  });

  it("leaves no empty line or space in an address without a street and a postal code", () => {
    const lines = openDetails({ ...ONLY_A_NAME, city: "Gdańsk" });

    expect(valueAfter(lines, "Address")).toBe("Gdańsk");
  });

  it.each([
    ["en", "Poland"],
    ["pl", "Polska"],
  ] as const)("in %s names the country %s", (locale, name) => {
    const lines = openDetails(NORTHWIND, locale);

    expect(lines).toContain(name);
    expect(lines).not.toContain("PL");
  });

  it("opens the website without handing over this page", () => {
    openDetails(NORTHWIND);

    const website = screen.getByRole("link", { name: /northwind\.example/ });
    expect(website).toHaveAttribute("href", "https://northwind.example");
    expect(website).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("shows texts that look like HTML as text", () => {
    const lines = openDetails({
      ...NORTHWIND,
      street: "<b>Long</b>",
      city: "<b>Big</b>",
      owner: { value: "x", label: "<b>Marta</b>" },
    });

    expect(lines).toContain("<b>Long</b>");
    expect(lines).toContain("80-001 <b>Big</b>");
    expect(lines).toContain("<b>Marta</b>");
  });

  it.each([
    "Tax number",
    "Group",
    "Owner",
    "Address",
    "Email",
    "Phone",
    "Website",
  ])("has a dash when there is no %s", (label) => {
    expect(valueAfter(openDetails(ONLY_A_NAME), label)).toBe("–");
  });

  it("has no link when there is no website", () => {
    openDetails(ONLY_A_NAME);

    expect(screen.queryByRole("link")).toBeNull();
  });
});
