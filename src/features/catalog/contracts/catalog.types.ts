export interface UnitView {
  id: string;
  name: string;
  quantityDigits: number;
  isUsed: boolean;
}

export interface TaxRateView {
  id: string;
  name: string;
  percent: string;
}

export interface CatalogSettingsView {
  version: string | null;
  currency: string | null;
  defaultTaxRateId: string | null;
  defaultUnitId: string | null;
  defaultMinMarginPercent?: string | null;
}

export interface ProductRow {
  id: string;
  name: string;
  codes: string[];
  unitName: string;
  taxRateName: string;
}

export interface VariantView {
  id: string;
  code: string;
  name: string | null;
  isArchived: boolean;
}

export interface ProductDetails {
  id: string;
  version: string;
  name: string;
  description: string | null;
  unit: { id: string; name: string };
  taxRate: { id: string; name: string };
  variants: VariantView[];
  archivedAt: Date | null;
}

export interface ProductFacts {
  code: string;
  name: string;
  description: string;
  unitName: string;
  quantityDigits: number;
  taxRateId: string;
  taxRateName: string;
  taxPercent: string;
}

export interface TaxRateFacts {
  id: string;
  name: string;
  percent: string;
}
