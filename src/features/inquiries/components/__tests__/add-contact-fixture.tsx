import { screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { createContactSchema } from "../../contracts/inquiry.schemas";
import type { InquiryDetails } from "../../contracts/inquiry.types";
import { LinkContact } from "../link-contact";
import {
  button,
  commands,
  open,
  resetInquiriesUi,
  type AppOptions,
  type User,
} from "./inquiries-ui-fixture";
import { COMPANY_ID, INQUIRY, OTHER_COMPANY_ID } from "./inquiry-data";

export const NEW_COMPANY = "Add a new one: Northwind Traders";
export const NO_COMPANY = "Do not add a company";
export const EXISTING_COMPANY = "Choose from contacts";

async function answerRequest(input: string | URL | Request): Promise<Response> {
  const { pathname } = new URL(String(input), "https://app.example");
  if (pathname !== "/api/contacts/companies/options") {
    throw new Error(`Nothing answers ${pathname}`);
  }
  return Response.json({
    options: [
      { value: COMPANY_ID, label: "Contoso" },
      { value: OTHER_COMPANY_ID, label: "Fabrikam" },
    ],
    hasMore: false,
  });
}

export function resetAddContact(): void {
  resetInquiriesUi();
  vi.stubGlobal("fetch", answerRequest);
}

export async function openDialog(
  changed: Partial<InquiryDetails> = {},
  options: AppOptions = {},
): Promise<User> {
  const user = open(
    <LinkContact inquiry={{ ...INQUIRY, ...changed }} matches={[]} />,
    options,
  );
  await user.click(button(/^(Add to contacts|Dodaj do kontaktów)$/));
  await screen.findByRole("dialog");
  return user;
}

export function dialog(): HTMLElement {
  return screen.getByRole("dialog");
}

export function radio(name: string): HTMLElement {
  return within(dialog()).getByRole("radio", { name });
}

export function companyField(): HTMLElement {
  return within(dialog()).getByRole("combobox", {
    name: /^Company from contacts/,
  });
}

export function saveButton(): HTMLElement {
  const save = within(dialog())
    .getAllByRole("button")
    .find((candidate) => candidate.getAttribute("type") === "submit");
  if (save === undefined) {
    throw new Error("The dialog has no button that saves");
  }
  return save;
}

export function sentContact(call = 0): unknown {
  return commands.createContact.mock.calls[call]?.[0];
}

// WHY: an empty field may be sent as "" or as null, and the schema makes them the same.
export function savedContact(call = 0): unknown {
  return createContactSchema.parse(sentContact(call));
}
