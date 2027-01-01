import { defineArchive } from "@/shared/lib/archive/define-archive";

export const taxRateArchive = defineArchive({
  key: "catalog.tax-rate",
  model: "TaxRate",
});

export const productArchive = defineArchive({
  key: "catalog.product",
  model: "Product",
});

export const variantArchive = defineArchive({
  key: "catalog.variant",
  model: "ProductVariant",
});

export const priceListArchive = defineArchive({
  key: "catalog.price-list",
  model: "PriceList",
});
