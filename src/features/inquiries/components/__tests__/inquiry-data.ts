import type {
  ContactMatch,
  InquiryContact,
  InquiryDetails,
  InquiryRow,
} from "../../contracts/inquiry.types";
import { MARTA_ID } from "./inquiries-ui-fixture";

export const INQUIRY_ID = "0190a000-0000-7000-8000-000000000101";
export const OTHER_INQUIRY_ID = "0190a000-0000-7000-8000-000000000102";

export const PERSON_ID = "0190a000-0000-7000-8000-000000000401";
export const COMPANY_ID = "0190a000-0000-7000-8000-000000000301";
export const OTHER_COMPANY_ID = "0190a000-0000-7000-8000-000000000302";

export const FIRST: InquiryRow = {
  id: INQUIRY_ID,
  sender: "Anna Kowalska",
  company: "Northwind Traders",
  formTitle: "Website",
  status: "in_progress",
  ownerName: "Marta Nowak",
  createdAt: new Date("2027-03-01T03:30:00.000Z"),
};

export const SECOND: InquiryRow = {
  id: OTHER_INQUIRY_ID,
  sender: "jan@example.com",
  company: null,
  formTitle: "Old fair",
  status: "new",
  ownerName: null,
  createdAt: new Date("2027-03-02T15:05:00.000Z"),
};

export const INQUIRY: InquiryDetails = {
  id: INQUIRY_ID,
  sender: "Anna Kowalska",
  email: "anna@example.com",
  name: "Anna Kowalska",
  phone: "+48 600 100 200",
  company: "Northwind Traders",
  message: "I need <b>ten</b> copper cables",
  consentText: "I agree to everything",
  formTitle: "Website",
  status: "new",
  result: null,
  note: "Call after 10",
  owner: { value: MARTA_ID, label: "Marta Nowak" },
  contact: null,
  createdAt: new Date("2027-03-01T03:30:00.000Z"),
};

export const CONTACT: InquiryContact = {
  personId: PERSON_ID,
  personName: "Anna Zielińska",
  company: { id: COMPANY_ID, name: "Contoso" },
};

export const ERASED: InquiryDetails = {
  ...INQUIRY,
  sender: null,
  email: null,
  name: null,
  phone: null,
  company: null,
  message: null,
  note: null,
  status: "done",
  result: "answered",
  contact: { personId: PERSON_ID, personName: null, company: null },
};

export const MATCH: ContactMatch = {
  personId: PERSON_ID,
  personName: "Anna Zielińska",
  company: { id: COMPANY_ID, name: "Contoso" },
};
