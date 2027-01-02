import type { QuoteStatus } from "../../contracts/quote-status";
import type {
  FormChoices,
  QuoteDetails,
  QuoteItemView,
} from "../../contracts/quote.types";
import {
  ANNA_ID,
  NORTHWIND_ID,
  OLD_VERSION,
  OLGA_ID,
  QUOTE_ID,
} from "./quotes-ui-fixture";

export const CABLE_ID = "0190a000-0000-7000-8000-0000000000e1";
export const LAMP_ID = "0190a000-0000-7000-8000-0000000000e2";
export const PAINT_ID = "0190a000-0000-7000-8000-0000000000e3";
export const FULL_RATE_ID = "0190a000-0000-7000-8000-0000000000d1";
export const LOW_RATE_ID = "0190a000-0000-7000-8000-0000000000d2";
const VERSION_ID = "0190a000-0000-7000-8000-000000000101";

export const CABLE = "CAB-1 · Copper cable";
export const LAMP = "LAMP · Desk lamp";
export const PAINT = "RED · Red paint";

export const CHOICES: FormChoices = {
  today: "2027-03-01",
  validUntil: "2027-03-31",
  ownerId: OLGA_ID,
  currency: "EUR",
  taxRateId: FULL_RATE_ID,
  taxRates: [
    { value: FULL_RATE_ID, label: "Full" },
    { value: LOW_RATE_ID, label: "Reduced" },
  ],
};

export const CABLE_ITEM: QuoteItemView = {
  id: "0190a000-0000-7000-8000-000000000201",
  variantId: CABLE_ID,
  code: "CAB-1",
  name: "Copper cable",
  description: null,
  unitName: "m",
  quantityDigits: 2,
  quantity: "2",
  listPrice: "100",
  priceListName: "Standard",
  unitPrice: "100",
  discountPercent: "10",
  net: "180",
  taxRateId: FULL_RATE_ID,
  taxRateName: "Full",
  isAvailable: true,
  before: null,
};

export const DELIVERY_ITEM: QuoteItemView = {
  id: "0190a000-0000-7000-8000-000000000202",
  variantId: null,
  code: null,
  name: "Delivery",
  description: "To the door",
  unitName: "pcs",
  quantityDigits: 3,
  quantity: "1",
  listPrice: null,
  priceListName: null,
  unitPrice: "20",
  discountPercent: "0",
  net: "20",
  taxRateId: LOW_RATE_ID,
  taxRateName: "Reduced",
  isAvailable: true,
  before: null,
};

export const DRAFT: QuoteDetails = {
  id: QUOTE_ID,
  number: "Q/1/2027",
  company: { id: NORTHWIND_ID, name: "Northwind Traders", isArchived: false },
  person: { id: ANNA_ID, name: "Anna Kowalska" },
  owner: { id: OLGA_ID, name: "Olga Owner" },
  currency: "EUR",
  archivedAt: null,
  wasSent: false,
  canHaveNewVersion: false,
  currentVersionNumber: 1,
  versions: [
    {
      versionNumber: 1,
      status: "draft",
      gross: "243",
      validUntil: "2027-04-15",
    },
  ],
  current: {
    id: VERSION_ID,
    versionNumber: 1,
    version: OLD_VERSION,
    status: "draft",
    validUntil: "2027-04-15",
    introduction: "Good morning",
    terms: "Paid in 14 days",
    internalNote: "Asks for more",
    approvalReasons: [],
    isSent: false,
    sentTo: null,
    hasLostPerson: false,
    net: "200",
    tax: "43",
    gross: "243",
    items: [CABLE_ITEM, DELIVERY_ITEM],
    rates: [
      { taxRateId: FULL_RATE_ID, taxRateName: "Full", net: "180", tax: "41.4" },
      { taxRateId: LOW_RATE_ID, taxRateName: "Reduced", net: "20", tax: "1.6" },
    ],
  },
};

export const PRIVATE_DRAFT: QuoteDetails = {
  ...DRAFT,
  company: null,
  person: { id: ANNA_ID, name: "Anna Nowak" },
};

export const WITHOUT_CUSTOMER: QuoteDetails = {
  ...DRAFT,
  company: null,
  person: null,
};

export function inStatus(status: QuoteStatus): QuoteDetails {
  return {
    ...DRAFT,
    versions: DRAFT.versions.map((version) => ({ ...version, status })),
    current: { ...DRAFT.current, status },
  };
}

export const TWO_VERSIONS: QuoteDetails = {
  ...DRAFT,
  wasSent: true,
  currentVersionNumber: 2,
  versions: [
    {
      versionNumber: 2,
      status: "draft",
      gross: "243",
      validUntil: "2027-04-15",
    },
    {
      versionNumber: 1,
      status: "sent",
      gross: "110.7",
      validUntil: "2027-03-20",
    },
  ],
  current: { ...DRAFT.current, versionNumber: 2 },
};

export const FIRST_OF_TWO: QuoteDetails = {
  ...TWO_VERSIONS,
  current: {
    ...DRAFT.current,
    id: "0190a000-0000-7000-8000-000000000100",
    versionNumber: 1,
    status: "sent",
    gross: "110.7",
    validUntil: "2027-03-20",
    isSent: true,
    sentTo: "Anna Kowalska",
  },
};

export const PRIVATE_SENT_BEFORE: QuoteDetails = {
  ...TWO_VERSIONS,
  company: null,
  person: { id: ANNA_ID, name: "Anna Nowak" },
};

export const PRIVATE_ERASED: QuoteDetails = {
  ...PRIVATE_SENT_BEFORE,
  person: { id: ANNA_ID, name: "" },
};
