export interface PriceStep {
  minQuantity: string;
  unitPrice: string;
}

export interface PriceRequest {
  companyId: string | null;
  mayCompanyBeArchived?: boolean;
  currency: string;
  day: string;
  lines: readonly { variantId: string; quantity: string }[];
}

export type FoundPrice =
  | {
      status: "priced";
      unitPrice: string;
      priceListId: string;
      priceListName: string;
    }
  | { status: "no-price" }
  | { status: "not-found" };

export type PriceListState = "valid" | "future" | "ended";

export interface PriceListRow {
  id: string;
  name: string;
  currency: string;
  forEveryone: boolean;
  groupNames: string[];
  validFrom: string | null;
  validTo: string | null;
  state: PriceListState;
}

export interface PriceListDetails {
  id: string;
  version: string;
  name: string;
  currency: string;
  forEveryone: boolean;
  groups: { id: string; name: string }[];
  validFrom: string | null;
  validTo: string | null;
  hasPrices: boolean;
  archivedAt: Date | null;
  sameStart: { id: string; name: string }[];
}

export interface VariantPrices {
  variantId: string;
  code: string;
  name: string;
  unitName: string;
  quantityDigits: number;
  steps: PriceStep[];
}

export interface ProductPriceList {
  priceListId: string;
  priceListName: string;
  currency: string;
  variants: { code: string; name: string | null; steps: PriceStep[] }[];
}
