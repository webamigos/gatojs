import { readdirSync } from "node:fs";
import path from "node:path";
import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GET as getPrice } from "@/app/api/catalog/price/route";
import { GET as getVariantOptions } from "@/app/api/catalog/variants/options/route";
import { TestIntlProvider } from "@/test/intl";
import * as catalogApi from "../api";
import { findPriceQuery } from "../services/queries/find-price-query";
import { findProductsQuery } from "../services/queries/find-products-query";
import { getCostsQuery } from "../services/queries/get-costs-query";
import { getPriceListQuery } from "../services/queries/get-price-list-query";
import { getProductQuery } from "../services/queries/get-product-query";
import { getSettingsQuery } from "../services/queries/get-settings-query";
import { listCustomerGroupsQuery } from "../services/queries/list-customer-groups-query";
import { listPriceListsQuery } from "../services/queries/list-price-lists-query";
import { listPricesQuery } from "../services/queries/list-prices-query";
import { listProductPricesQuery } from "../services/queries/list-product-prices-query";
import { listProductsQuery } from "../services/queries/list-products-query";
import { listTaxRatesQuery } from "../services/queries/list-tax-rates-query";
import { listUnitsQuery } from "../services/queries/list-units-query";
import { previewPriceQuery } from "../services/queries/preview-price-query";
import { searchVariantsQuery } from "../services/queries/search-variants-query";
import { wholeText } from "./costs-fixture";
import { messages } from "./next-fixture";
import { within } from "./within-organization-fixture";

export interface Records {
  product: string;
  variant: string;
  priceList: string;
  taxRate: string;
}

export type Case = (records: Records) => Promise<unknown>;

const SRC = path.resolve(import.meta.dirname, "../../..");
const PAGES = "app/[locale]/(app)/catalog";
const ROUTES = "app/api/catalog";

export function filesNamed(name: RegExp, directory: string): string[] {
  return readdirSync(path.join(SRC, directory), {
    recursive: true,
    encoding: "utf8",
  })
    .map((file) => file.replaceAll(path.sep, "/"))
    .filter((file) => name.test(file) && !file.includes("__tests__"))
    .toSorted();
}

export const queryFiles = () =>
  filesNamed(/\.tsx?$/, "features/catalog/services/queries");
export const routeFiles = () => filesNamed(/(^|\/)route\.ts$/, ROUTES);
export const pageFiles = () => filesNamed(/(^|\/)page\.tsx$/, PAGES);
export const apiFunctions = () => Object.keys(catalogApi).toSorted();

const asked = (variantId: string) => ({
  currency: "PLN",
  day: "2027-03-15",
  variantId,
  quantity: "1",
});

export const QUERIES: Record<string, Case> = {
  "find-price-query.ts": ({ variant }) => findPriceQuery(asked(variant)),
  "find-products-query.ts": () => findProductsQuery({ limit: 50, offset: 0 }),
  "get-costs-query.ts": ({ product }) => getCostsQuery(product),
  "get-price-list-query.ts": ({ priceList }) => getPriceListQuery(priceList),
  "get-product-query.ts": ({ product }) => getProductQuery(product),
  "get-settings-query.ts": () => getSettingsQuery(),
  "list-customer-groups-query.ts": () => listCustomerGroupsQuery(),
  "list-price-lists-query.ts": () => listPriceListsQuery({}),
  "list-prices-query.ts": ({ priceList }) => listPricesQuery(priceList, {}),
  "list-product-prices-query.ts": ({ product }) =>
    listProductPricesQuery(product),
  "list-products-query.ts": () => listProductsQuery({}),
  "list-tax-rates-query.ts": () => listTaxRatesQuery(),
  "list-units-query.ts": () => listUnitsQuery(),
  "preview-price-query.ts": ({ variant }) =>
    previewPriceQuery({ ...asked(variant), companyId: null }),
  "search-variants-query.ts": () => searchVariantsQuery("A"),
};

export const API: Record<string, Case> = {
  catalogDefaults: () =>
    within((db, context) => catalogApi.catalogDefaults(db, context)),
  listTaxRates: () =>
    within((db, context) => catalogApi.listTaxRates(db, context)),
  marginFacts: ({ variant }) =>
    within((db, context) =>
      catalogApi.marginFacts(db, context, {
        currency: "PLN",
        lines: [{ variantId: variant, net: "10000", quantity: "1" }],
      }),
    ),
  marginVerdicts: ({ variant }) =>
    within((db, context) =>
      catalogApi.marginVerdicts(db, context, {
        currency: "PLN",
        lines: [{ variantId: variant, net: "10000", quantity: "1" }],
      }),
    ),
  priceFor: ({ variant }) =>
    within((db, context) =>
      catalogApi.priceFor(db, context, {
        companyId: null,
        currency: "PLN",
        day: "2027-03-15",
        lines: [{ variantId: variant, quantity: "1" }],
      }),
    ),
  productFactsFor: ({ variant }) =>
    within((db, context) => catalogApi.productFactsFor(db, context, [variant])),
  readCosts: ({ variant }) =>
    within((db, context) => catalogApi.readCosts(db, context, [variant])),
  requireTaxRate: ({ taxRate }) =>
    within((db, context) => catalogApi.requireTaxRate(db, context, taxRate)),
};

async function bodyOf(response: Response): Promise<string> {
  if (!response.ok) {
    throw new Error(`The route answered ${response.status}`);
  }
  return `${JSON.stringify([...response.headers])}${await response.text()}`;
}

export const ROUTE_CALLS: Record<string, Case> = {
  "price/route.ts": async ({ variant }) =>
    bodyOf(
      await getPrice(
        new Request(
          `http://localhost/api/catalog/price?${new URLSearchParams(asked(variant))}`,
        ),
      ),
    ),
  "variants/options/route.ts": async () =>
    bodyOf(
      await getVariantOptions(
        new Request("http://localhost/api/catalog/variants/options?search=A"),
      ),
    ),
};

type Page = (props: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<Record<string, string>>;
}) => Promise<ReactNode>;

// WHY: the props of the elements go to the browser too, also when the markup does not show them.
async function open(file: string, id: string): Promise<string> {
  const { default: page } = (await import(
    /* @vite-ignore */ path.join(SRC, PAGES, file)
  )) as { default: Page };
  const content = await page({
    params: Promise.resolve({ locale: "en", id }),
    searchParams: Promise.resolve({}),
  });
  const props: ComponentProps<typeof TestIntlProvider> = {
    locale: "en",
    timeZone: "UTC",
    messages,
    children: content,
  };
  return `${wholeText(content)}\n${renderToStaticMarkup(
    createElement(TestIntlProvider, props),
  )}`;
}

export const PAGE_CALLS: Record<string, Case> = {
  "price-lists/[id]/edit/page.tsx": ({ priceList }) =>
    open("price-lists/[id]/edit/page.tsx", priceList),
  "price-lists/[id]/page.tsx": ({ priceList }) =>
    open("price-lists/[id]/page.tsx", priceList),
  "price-lists/new/page.tsx": () => open("price-lists/new/page.tsx", ""),
  "price-lists/page.tsx": () => open("price-lists/page.tsx", ""),
  "products/[id]/page.tsx": ({ product }) =>
    open("products/[id]/page.tsx", product),
  "products/new/page.tsx": () => open("products/new/page.tsx", ""),
  "products/page.tsx": () => open("products/page.tsx", ""),
  "settings/page.tsx": () => open("settings/page.tsx", ""),
};
