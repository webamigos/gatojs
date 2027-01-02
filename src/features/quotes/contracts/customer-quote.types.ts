import type { Buyer } from "./buyer.schemas";
import type { QuoteSums } from "./quote.types";

export interface CustomerItem {
  code: string | null;
  name: string;
  description: string | null;
  quantity: string;
  unitName: string;
  unitPrice: string;
  discountPercent: string;
  net: string;
  gross: string | null;
  taxRateName: string;
}

export interface CustomerRate {
  taxRateName: string;
  net: string;
  tax: string;
}

export interface ShownQuote extends QuoteSums {
  state: "open" | "expired" | "accepted" | "rejected";
  organizationName: string;
  number: string;
  versionNumber: number;
  sentOn: string | null;
  validUntil: string;
  answeredOn: string | null;
  buyer: Buyer;
  introduction: string | null;
  terms: string | null;
  currency: string;
  items: CustomerItem[];
  rates: CustomerRate[];
}

export type CustomerQuote = { state: "outdated" } | ShownQuote;
