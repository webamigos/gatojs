export interface VariantCostView {
  variantId: string;
  code: string;
  name: string | null;
  cost: string | null;
}

export interface ProductCosts {
  productId: string;
  version: string | null;
  currency: string | null;
  minMarginPercent: string | null;
  defaultMinMarginPercent: string | null;
  variants: VariantCostView[];
}

export interface MarginRequest {
  currency: string;
  lines: readonly { variantId: string | null; net: string; quantity: string }[];
}

export type MarginVerdict = "ok" | "below-minimum" | "unknown";

export interface MarginFacts {
  cost: string;
  marginPercent: string | null;
  minMarginPercent: string;
}
