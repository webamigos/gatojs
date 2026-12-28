import type { ModuleDef } from "@/shared/lib/modules/define-module";
import workflowsModule from "../module";
import { invoiceConfig, invoicePermissions } from "./invoice-access-fixture";
import { requestsModule } from "./requests-module-fixture";

export const paidInvoiceConfig = {
  ...invoiceConfig,
  organizationRoles: {
    ...invoiceConfig.organizationRoles,
    payer: {
      base: "member",
      label: { en: "Payer", pl: "Płatnik" },
      permissions: ["invoices.mark-paid"],
    },
  },
};

export const paidInvoiceModules: readonly ModuleDef[] = [
  workflowsModule,
  {
    ...requestsModule,
    permissions: {
      ...invoicePermissions,
      "invoices.mark-paid": {
        defaultRoles: ["owner"],
        labelKey: "permission-mark-paid",
      },
    },
  },
];
