export type { ProductFacts, TaxRateFacts } from "./contracts/catalog.types";
export type { MarginRequest, MarginVerdict } from "./contracts/cost.types";
export type { FoundPrice, PriceRequest } from "./contracts/price.types";
export { readCosts } from "./services/costs";
export { marginVerdicts } from "./services/margin-verdicts";
export { priceFor } from "./services/price-for";
export { productFactsFor } from "./services/product-facts";
export { requireTaxRate } from "./services/require-tax-rate";
