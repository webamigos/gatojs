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
  sender: string;
  company: string | null;
  formTitle: string;
  status: InquiryStatus;
  ownerName: string | null;
  createdAt: Date;
}

export interface InquiryDetails {
  id: string;
  sender: string;
  email: string;
  name: string | null;
  phone: string | null;
  company: string | null;
  message: string;
  consentText: string | null;
  formTitle: string;
  status: InquiryStatus;
  result: InquiryResult | null;
  note: string | null;
  owner: SelectOption | null;
  createdAt: Date;
}
