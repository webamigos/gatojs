import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import {
  findPriceInputSchema,
  findProductsInputSchema,
  foundProductsSchema,
  readPriceSchema,
} from "./contracts/catalog-for-ai.schemas";
import { findPriceQuery } from "./services/queries/find-price-query";
import { findProductsQuery } from "./services/queries/find-products-query";

export const mcpTools = defineMcpTools("catalog", {
  "catalog.search-products": defineQueryTool({
    title: "Search products",
    description:
      "Finds products of the organization, each variant on its own: variantId, code, name and unit. Archived ones are left out. When hasMore is true, add the number of returned items to offset to read on.",
    input: findProductsInputSchema,
    output: foundProductsSchema,
    permission: "catalog.view",
    run: findProductsQuery,
  }),
  "catalog.get-price": defineQueryTool({
    title: "Read a price",
    description:
      "Gives the price of one unit of a product without tax, from the price list that applies to the company, the quantity and the day. Gives null when there is no price, or no such product or company.",
    input: findPriceInputSchema,
    output: readPriceSchema,
    permission: "catalog.view",
    run: findPriceQuery,
  }),
});
