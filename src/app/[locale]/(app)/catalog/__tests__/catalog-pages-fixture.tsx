import { createTranslator } from "next-intl";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { vi } from "vitest";
import {
  FULL_RATE_ID,
  HOUR_ID,
  inCatalogApp,
  LOW_RATE_ID,
  MESSAGES,
  PIECE_ID,
  type Locale,
} from "@/features/catalog/components/__tests__/catalog-ui-fixture";
import type {
  CatalogSettingsView,
  ProductDetails,
  ProductRow,
  TaxRateView,
  UnitView,
} from "@/features/catalog/contracts/catalog.types";
import type { ProductCosts } from "@/features/catalog/contracts/cost.types";
import type {
  PriceListDetails,
  PriceListRow,
  ProductPriceList,
  VariantPrices,
} from "@/features/catalog/contracts/price.types";
import catalogModule from "@/features/catalog/module";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { SelectOption } from "@/shared/lib/options/select-option";
import type { PaginatedResult } from "@/shared/types/common";

export const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

const pageLocale: { value: Locale } = { value: "en" };

export const pageIntl = {
  setRequestLocale: (locale: Locale) => {
    pageLocale.value = locale;
  },
  getLocale: async () => pageLocale.value,
  getTranslations: async () =>
    createTranslator({
      locale: pageLocale.value,
      messages: MESSAGES[pageLocale.value],
      namespace: "catalog",
    }),
};

export const registry = { modules: [catalogModule] };

export const config = {
  default: {
    organizationRoles: {
      editor: {
        base: "member",
        permissions: ["catalog.edit"],
        label: { en: "Editor" },
      },
      pricer: {
        base: "member",
        permissions: ["catalog.edit-prices"],
        label: { en: "Administrator of prices" },
      },
      auditor: {
        base: "member",
        permissions: ["catalog.view-costs"],
        label: { en: "Auditor" },
      },
      accountant: {
        base: "member",
        permissions: ["catalog.edit-prices", "catalog.view-costs"],
        label: { en: "Accountant" },
      },
    },
  },
};

const PEOPLE = {
  owner: { orgRole: "owner", memberRole: "owner" },
  reader: { orgRole: "member", memberRole: "member" },
  editor: { orgRole: "member", memberRole: "editor" },
  pricer: { orgRole: "member", memberRole: "pricer" },
  auditor: { orgRole: "member", memberRole: "auditor" },
  accountant: { orgRole: "member", memberRole: "accountant" },
} as const;

export type Person = keyof typeof PEOPLE;

export const UNIT_ROWS: UnitView[] = [
  { id: HOUR_ID, name: "h", quantityDigits: 2, isUsed: false },
  { id: PIECE_ID, name: "pcs", quantityDigits: 0, isUsed: true },
];

export const RATE_ROWS: TaxRateView[] = [
  { id: FULL_RATE_ID, name: "Full", percent: "23" },
  { id: LOW_RATE_ID, name: "Reduced", percent: "7.5" },
];

export const session = {
  resolveOrgContext: vi.fn<() => Promise<OrgContext>>(),
};

export const queries = {
  products: vi.fn<(input: unknown) => Promise<PaginatedResult<ProductRow>>>(),
  product: vi.fn<(id: string) => Promise<ProductDetails | null>>(),
  settings: vi.fn<() => Promise<CatalogSettingsView>>(),
  units: vi.fn<() => Promise<UnitView[]>>(),
  rates: vi.fn<() => Promise<TaxRateView[]>>(),
  priceLists:
    vi.fn<(input: unknown) => Promise<PaginatedResult<PriceListRow>>>(),
  priceList: vi.fn<(id: string) => Promise<PriceListDetails | null>>(),
  prices:
    vi.fn<
      (id: string, input: unknown) => Promise<PaginatedResult<VariantPrices>>
    >(),
  productPrices: vi.fn<(id: string) => Promise<ProductPriceList[]>>(),
  groups: vi.fn<() => Promise<SelectOption[]>>(),
  costs: vi.fn<(productId: string) => Promise<ProductCosts | null>>(),
};

export const queryFiles = {
  products: { listProductsQuery: queries.products },
  product: { getProductQuery: queries.product },
  settings: { getSettingsQuery: queries.settings },
  units: { listUnitsQuery: queries.units },
  rates: { listTaxRatesQuery: queries.rates },
  priceLists: { listPriceListsQuery: queries.priceLists },
  priceList: { getPriceListQuery: queries.priceList },
  prices: { listPricesQuery: queries.prices },
  productPrices: { listProductPricesQuery: queries.productPrices },
  groups: { listCustomerGroupsQuery: queries.groups },
  costs: { getCostsQuery: queries.costs },
};

export function signInAs(person: Person): void {
  session.resolveOrgContext.mockReset().mockResolvedValue({
    userId: "0190a000-0000-7000-8000-0000000000c1",
    organizationId: "0190a000-0000-7000-8000-00000000000a",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "America/New_York",
    ...PEOPLE[person],
  });
}

export function signOut(): void {
  session.resolveOrgContext
    .mockReset()
    .mockRejectedValue(new Error("NEXT_REDIRECT /sign-in"));
}

export function resetQueries(): void {
  queries.products.mockReset();
  queries.product.mockReset();
  queries.settings.mockReset().mockResolvedValue({
    version: "2027-03-01T10:00:00.123Z",
    currency: "PLN",
    defaultUnitId: PIECE_ID,
    defaultTaxRateId: LOW_RATE_ID,
    defaultMinMarginPercent: "12.5",
  });
  queries.units.mockReset().mockResolvedValue(UNIT_ROWS);
  queries.rates.mockReset().mockResolvedValue(RATE_ROWS);
  queries.priceLists.mockReset();
  queries.priceList.mockReset();
  queries.prices.mockReset();
  queries.productPrices.mockReset().mockResolvedValue([]);
  queries.groups.mockReset().mockResolvedValue([]);
  queries.costs.mockReset().mockResolvedValue(null);
}

export function readQueries(): string[] {
  return Object.entries(queries)
    .filter(([, query]) => query.mock.calls.length > 0)
    .map(([name]) => name);
}

export function showPage(content: ReactNode, locale: Locale = "en") {
  return render(inCatalogApp(content, { locale }));
}
