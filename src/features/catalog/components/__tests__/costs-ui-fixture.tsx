import { act, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ProductCosts, VariantCostView } from "../../contracts/cost.types";
import { CostsCard } from "../costs-card";
import {
  inCatalogApp,
  LARGE_ID,
  OLD_VERSION,
  page,
  PRODUCT_ID,
  SMALL_ID,
  type Locale,
  type User,
} from "./catalog-ui-fixture";

export const MINIMUM = "Lowest margin of this product";
export const NO_COST =
  /No cost\. Quotes with this product will need an approval\./;

export const SMALL: VariantCostView = {
  variantId: SMALL_ID,
  code: "DESK-S",
  name: "Small",
  cost: "80",
};
export const LARGE: VariantCostView = {
  variantId: LARGE_ID,
  code: "DESK-L",
  name: "Large",
  cost: null,
};

export const ONE: ProductCosts = {
  productId: PRODUCT_ID,
  version: OLD_VERSION,
  currency: "EUR",
  minMarginPercent: "20",
  defaultMinMarginPercent: "12.5",
  variants: [{ variantId: SMALL_ID, code: "DESK", name: null, cost: "80" }],
};
export const IN_SIZES: ProductCosts = { ...ONE, variants: [SMALL, LARGE] };

interface ShownCard {
  locale?: Locale;
  serviceMode?: boolean;
  canEdit?: boolean;
}

const database: { costs: ProductCosts } = { costs: ONE };

export function changeInDatabase(costs: ProductCosts): void {
  database.costs = costs;
}

export function openCosts(
  costs: ProductCosts,
  { canEdit = true, ...options }: ShownCard = {},
): User {
  changeInDatabase(costs);
  const shown = () =>
    inCatalogApp(
      <CostsCard costs={database.costs} canEdit={canEdit} />,
      options,
    );
  const { rerender } = render(shown());
  page.refresh = () => rerender(shown());
  return userEvent.setup();
}

export function refreshWith(costs: ProductCosts): void {
  changeInDatabase(costs);
  act(() => page.refresh());
}
