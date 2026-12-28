import type { ModuleDef } from "@/shared/lib/modules/define-module";
import workflowsModule from "../module";
import { invoiceConfig, invoicePermissions } from "./invoice-access-fixture";
import { requestsModule } from "./requests-module-fixture";

export const waitingConfig = {
  ...invoiceConfig,
  security: { requestTenantGuard: "error" },
  organizationRoles: {
    ...invoiceConfig.organizationRoles,
    controller: {
      base: "member",
      label: { en: "Controller", pl: "Kontroler" },
      permissions: ["invoices.decide", "invoices.approve-finance"],
    },
  },
};

const invoicesModule: ModuleDef = {
  key: "invoices",
  nav: [],
  routePrefixes: ["/invoices"],
  roles: ["owner", "admin", "member"],
  permissions: invoicePermissions,
};

// WHY: a member cannot open requests, although nothing in the workflow of orders asks for a permission.
const closedRequestsModule: ModuleDef = {
  ...requestsModule,
  roles: ["owner", "admin"],
};

export const waitingModules: readonly ModuleDef[] = [
  workflowsModule,
  closedRequestsModule,
  invoicesModule,
];
