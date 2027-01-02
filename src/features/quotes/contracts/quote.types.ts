import type { SelectOption } from "@/shared/lib/options/select-option";
import type { ApprovalReason } from "./approval-reason";
import type { BuyerKind } from "./buyer-kind";
import type { QuoteStatus } from "./quote-status";

export interface NamedRecord {
  id: string;
  name: string;
}

export interface RateTotal {
  taxRateId: string;
  net: string;
  tax: string;
}

export interface QuoteSums {
  net: string;
  tax: string;
  gross: string;
}

export interface NamedRateTotal extends RateTotal {
  taxRateName: string;
}

export interface QuoteCustomer {
  kind: BuyerKind;
  name: string | null;
}

export interface QuoteRow extends QuoteSums {
  id: string;
  number: string;
  customer: QuoteCustomer | null;
  ownerName: string | null;
  currency: string;
  status: QuoteStatus;
  validUntil: string;
}

// WHY: null says that the field is the same as before.
export interface ItemBefore {
  versionNumber: number;
  name: string | null;
  unitPrice: string | null;
  taxRateName: string | null;
}

export interface QuoteItemView {
  id: string;
  variantId: string | null;
  code: string | null;
  name: string;
  description: string | null;
  unitName: string;
  quantityDigits: number;
  quantity: string;
  listPrice: string | null;
  priceListName: string | null;
  unitPrice: string;
  discountPercent: string;
  net: string;
  taxRateId: string;
  taxRateName: string;
  isAvailable: boolean;
  before: ItemBefore | null;
}

export interface QuoteVersionSummary {
  versionNumber: number;
  status: QuoteStatus;
  gross: string;
  validUntil: string;
}

export interface QuoteVersionDetails extends QuoteSums {
  id: string;
  versionNumber: number;
  version: string;
  status: QuoteStatus;
  validUntil: string;
  introduction: string | null;
  terms: string | null;
  internalNote: string | null;
  approvalReasons: ApprovalReason[];
  isSent: boolean;
  sentTo: string | null;
  hasLostPerson: boolean;
  items: QuoteItemView[];
  rates: NamedRateTotal[];
}

export interface QuoteDetails {
  id: string;
  number: string;
  company: (NamedRecord & { isArchived: boolean }) | null;
  person: NamedRecord | null;
  owner: NamedRecord | null;
  currency: string;
  archivedAt: Date | null;
  wasSent: boolean;
  canHaveNewVersion: boolean;
  currentVersionNumber: number;
  versions: QuoteVersionSummary[];
  current: QuoteVersionDetails;
}

export interface PreviewItem {
  code: string | null;
  name: string;
  unitName: string;
  quantityDigits: number;
  taxRateName: string;
  listPrice: string | null;
  priceListName: string | null;
  unitPrice: string | null;
  net: string | null;
}

export interface TotalsPreview {
  items: (PreviewItem | null)[];
  totals: (QuoteSums & { rates: NamedRateTotal[] }) | null;
}

export interface QuoteSettingsView {
  version: string | null;
  approvalsOn: boolean;
  maxDiscountPercent: string;
  validForDays: number;
  linkDaysAfterEnd: number;
  consentText: Partial<Record<string, string | null>>;
}

export interface FormChoices {
  today: string;
  validUntil: string;
  ownerId: string | null;
  currency: string | null;
  taxRateId: string | null;
  taxRates: SelectOption[];
}

export interface NewCustomer {
  company: { id: string; name: string } | null;
  person: { id: string; name: string } | null;
}
