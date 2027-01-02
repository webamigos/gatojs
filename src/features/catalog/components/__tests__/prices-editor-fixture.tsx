import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PriceFilters } from "../../contracts/price-list.schemas";
import type {
  PriceListDetails,
  VariantPrices,
} from "../../contracts/price.types";
import { PricesCard } from "../prices-card";
import {
  inCatalogApp,
  page,
  type Locale,
  type User,
} from "./catalog-ui-fixture";
import { pageOf, STANDARD } from "./price-ui-fixture";

export interface Prices {
  list: PriceListDetails;
  variants: VariantPrices[];
  total?: number;
}

export const database: { current: Prices } = {
  current: { list: STANDARD, variants: [] },
};

interface CardOptions {
  list?: Partial<PriceListDetails>;
  filters?: Partial<PriceFilters>;
  canEdit?: boolean;
  serviceMode?: boolean;
  total?: number;
  locale?: Locale;
}

export function openPrices(
  variants: VariantPrices[],
  {
    list,
    filters,
    canEdit = true,
    serviceMode,
    total,
    locale,
  }: CardOptions = {},
): User {
  database.current = { list: { ...STANDARD, ...list }, variants, total };
  const shown = () =>
    inCatalogApp(
      <PricesCard
        list={database.current.list}
        result={pageOf(database.current.variants, database.current.total)}
        filters={{
          page: 1,
          pageSize: 50,
          search: undefined,
          sortBy: "name",
          sortDir: "asc",
          missing: false,
          ...filters,
        }}
        canEdit={canEdit}
      />,
      { serviceMode, locale },
    );
  const { rerender } = render(shown());
  page.refresh = () => rerender(shown());
  return userEvent.setup();
}
