import type { ModulePermission } from "@/shared/lib/modules/define-module";

export const invoicePermissions: Record<string, ModulePermission> = {
  "invoices.submit": {
    defaultRoles: ["owner", "admin", "member"],
    labelKey: "permission-submit",
  },
  "invoices.decide": { defaultRoles: ["owner"], labelKey: "permission-decide" },
  "invoices.approve-department": {
    defaultRoles: ["owner"],
    labelKey: "permission-department",
  },
  "invoices.approve-finance": {
    defaultRoles: ["owner"],
    labelKey: "permission-finance",
  },
};

export const invoiceConfig = {
  security: { requestTenantGuard: "error" },
  organizationRoles: {
    head: {
      base: "member",
      label: { en: "Head of department", pl: "Kierownik działu" },
      permissions: ["invoices.decide", "invoices.approve-department"],
    },
    finance: {
      base: "member",
      label: { en: "Finance", pl: "Finanse" },
      permissions: ["invoices.decide", "invoices.approve-finance"],
    },
    decider: {
      base: "member",
      label: { en: "Decider", pl: "Decydent" },
      permissions: ["invoices.decide"],
    },
    outsider: {
      base: "member",
      label: { en: "Approver who does not decide", pl: "Bez udziału" },
      permissions: ["invoices.approve-department", "invoices.approve-finance"],
    },
  },
};
