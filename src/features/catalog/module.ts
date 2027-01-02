import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "catalog",
  requires: ["contacts"],
  nav: [
    {
      id: "catalog.products",
      href: "/catalog/products",
      labelKey: "nav-products",
      icon: "package",
      order: 30,
      permission: "catalog.view",
    },
    {
      id: "catalog.price-lists",
      href: "/catalog/price-lists",
      labelKey: "nav-price-lists",
      icon: "tags",
      order: 31,
      permission: "catalog.view",
    },
  ],
  routePrefixes: ["/catalog"],
  roles: ["owner", "admin", "member"],
  permissions: {
    "catalog.view": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-view",
    },
    "catalog.edit": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-edit",
    },
    "catalog.edit-prices": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-edit-prices",
    },
    "catalog.view-costs": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-view-costs",
    },
  },
  commands: [
    "catalog.save-unit",
    "catalog.delete-unit",
    "catalog.save-tax-rate",
    "catalog.archive-tax-rate",
    "catalog.update-settings",
    "catalog.set-costs",
    "catalog.create-product",
    "catalog.update-product",
    "catalog.archive-product",
    "catalog.restore-product",
    "catalog.archive-variant",
    "catalog.restore-variant",
    "catalog.save-price-list",
    "catalog.set-prices",
    "catalog.archive-price-list",
    "catalog.restore-price-list",
  ],
  auditActions: [
    {
      action: "catalog.dictionary-changed",
      labelKey: "audit-dictionary-changed",
    },
    { action: "catalog.settings-changed", labelKey: "audit-settings-changed" },
    { action: "catalog.product-created", labelKey: "audit-product-created" },
    { action: "catalog.product-updated", labelKey: "audit-product-updated" },
    { action: "catalog.price-list-saved", labelKey: "audit-price-list-saved" },
    { action: "catalog.prices-changed", labelKey: "audit-prices-changed" },
    { action: "catalog.costs-changed", labelKey: "audit-costs-changed" },
  ],
});
