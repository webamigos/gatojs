import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CompanyPersonRow } from "../../contracts/person.types";
import { CompanyPeople } from "../company-people";
import {
  ANNA_ID,
  COMPANY_ID,
  inContactsApp,
  PIOTR_ID,
} from "./contacts-ui-fixture";

export const ANNA: CompanyPersonRow = {
  id: ANNA_ID,
  name: "Anna Zielińska",
  email: "anna@mail.test",
  phone: "+48 600 300 400",
  jobTitle: "Accountant",
  isPrimary: true,
};

export const PIOTR: CompanyPersonRow = {
  id: PIOTR_ID,
  name: "Piotr",
  email: null,
  phone: null,
  jobTitle: null,
  isPrimary: false,
};

export function openPeople({
  people = [ANNA, PIOTR],
  canEdit = true,
  serviceMode = false,
}: {
  people?: CompanyPersonRow[];
  canEdit?: boolean;
  serviceMode?: boolean;
} = {}) {
  render(
    inContactsApp(
      <CompanyPeople
        companyId={COMPANY_ID}
        people={people}
        canEdit={canEdit}
      />,
      { serviceMode },
    ),
  );
  return userEvent.setup();
}

export type User = ReturnType<typeof openPeople>;

export async function findDialog(name: string) {
  return within(await screen.findByRole("dialog", { name }));
}
