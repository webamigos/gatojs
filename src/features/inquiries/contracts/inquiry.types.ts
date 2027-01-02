import type { SelectOption } from "@/shared/lib/options/select-option";
import type { InquiryResult, InquiryStatus } from "./inquiry-status";

export interface NewInquiry {
  formId: string;
  email: string;
  name: string | null;
  phone: string | null;
  company: string | null;
  message: string;
}

export interface InquiryRow {
  id: string;
  sender: string | null;
  company: string | null;
  formTitle: string;
  status: InquiryStatus;
  ownerName: string | null;
  createdAt: Date;
}

export interface InquiryDetails {
  id: string;
  sender: string | null;
  email: string | null;
  name: string | null;
  phone: string | null;
  company: string | null;
  message: string | null;
  consentText: string | null;
  formTitle: string;
  status: InquiryStatus;
  result: InquiryResult | null;
  note: string | null;
  owner: SelectOption | null;
  contact: InquiryContact | null;
  createdAt: Date;
}

export interface InquiryContact {
  personId: string;
  personName: string | null;
  company: { id: string; name: string } | null;
}

export interface ContactMatch {
  personId: string;
  personName: string;
  company: { id: string; name: string } | null;
}

export interface InquirySettingsView {
  version: string | null;
  keepMonths: number;
}
