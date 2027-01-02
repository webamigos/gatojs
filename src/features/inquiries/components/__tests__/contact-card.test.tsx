import { screen, within } from "@testing-library/react";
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

import type {
  ContactMatch,
  InquiryDetails,
} from "../../contracts/inquiry.types";
import { ContactCard } from "../contact-card";
import {
  button,
  open,
  prepareBrowser,
  region,
  resetInquiriesUi,
  type AppOptions,
} from "./inquiries-ui-fixture";
import { CONTACT, ERASED, INQUIRY, MATCH } from "./inquiry-data";

interface Shown {
  inquiry?: InquiryDetails;
  matches?: ContactMatch[] | null;
  canOpenContacts?: boolean;
}

const LINKED = { ...INQUIRY, contact: CONTACT };

function show(
  { inquiry = LINKED, matches = null, canOpenContacts = true }: Shown = {},
  options?: AppOptions,
) {
  return open(
    <ContactCard
      inquiry={inquiry}
      matches={matches}
      canOpenContacts={canOpenContacts}
      actions={<a href="https://app.example/made">Make something</a>}
    />,
    options,
  );
}

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("the contact of a linked inquiry", () => {
  it("is a person and a company with links to their pages", () => {
    show();

    const card = within(region("Contact"));
    expect(card.getByRole("link", { name: "Anna Zielińska" })).toHaveAttribute(
      "href",
      "/contacts/people/0190a000-0000-7000-8000-000000000401",
    );
    expect(card.getByRole("link", { name: "Contoso" })).toHaveAttribute(
      "href",
      "/contacts/companies/0190a000-0000-7000-8000-000000000301",
    );
  });

  it("is only text for a person who may not see contacts", () => {
    show({ canOpenContacts: false });

    const card = within(region("Contact"));
    expect(card.getByText("Anna Zielińska")).toBeVisible();
    expect(card.getByText("Contoso")).toBeVisible();
    expect(card.queryByRole("link", { name: "Anna Zielińska" })).toBeNull();
    expect(card.queryByRole("link", { name: "Contoso" })).toBeNull();
  });

  it("can be without a company", () => {
    show({ inquiry: { ...INQUIRY, contact: { ...CONTACT, company: null } } });

    expect(region("Contact")).toHaveTextContent("Anna Zielińska");
    expect(region("Contact")).toHaveTextContent("No company");
  });

  it("has what other modules can make for it", () => {
    show();

    expect(screen.getByRole("link", { name: "Make something" })).toBeVisible();
  });

  it("cannot be linked or added again, and nothing says that it is missing", () => {
    show({ matches: [MATCH] });

    expect(region("Contact")).toHaveTextContent("Anna Zielińska");
    expect(region("Contact")).not.toHaveTextContent(
      "This person is not in contacts yet.",
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("is named in Polish", () => {
    show(
      { inquiry: { ...INQUIRY, contact: { ...CONTACT, company: null } } },
      { locale: "pl" },
    );

    expect(region("Kontakt")).toHaveTextContent("Osoba");
    expect(region("Kontakt")).toHaveTextContent("Bez firmy");
  });
});

describe("the contact of a person whose personal data was removed", () => {
  it("has no name, and nothing can be made for it", () => {
    show({ inquiry: ERASED });

    expect(region("Contact")).toHaveTextContent("Personal data removed");
    expect(region("Contact")).not.toHaveTextContent("null");
    expect(screen.queryByRole("link", { name: "Make something" })).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("can still have a company", () => {
    show({
      inquiry: { ...ERASED, contact: { ...CONTACT, personName: null } },
    });

    expect(region("Contact")).toHaveTextContent("Personal data removed");
    expect(region("Contact")).toHaveTextContent("Contoso");
  });
});

describe("the contact of an inquiry that is not linked", () => {
  it("is only a sentence for a person who may not link", () => {
    show({ inquiry: INQUIRY });

    expect(region("Contact")).toHaveTextContent(
      "This person is not in contacts yet.",
    );
    expect(within(region("Contact")).queryByRole("button")).toBeNull();
  });

  it("is in that case a sentence in Polish", () => {
    show({ inquiry: INQUIRY }, { locale: "pl" });

    expect(region("Kontakt")).toHaveTextContent(
      "Tej osoby nie ma jeszcze w kontaktach.",
    );
  });

  it("can be linked to a person with the same email, or added", () => {
    show({ inquiry: INQUIRY, matches: [MATCH] });

    expect(region("Contact")).toHaveTextContent("Anna Zielińska, Contoso");
    expect(button("Link: Anna Zielińska, Contoso")).toBeEnabled();
    expect(button("Add to contacts")).toBeEnabled();
  });

  it("can only be added when nobody has the same email", () => {
    show({ inquiry: INQUIRY, matches: [] });

    expect(within(region("Contact")).getAllByRole("button")).toEqual([
      button("Add to contacts"),
    ]);
    expect(region("Contact")).not.toHaveTextContent(
      "Contacts with the same email",
    );
  });
});
