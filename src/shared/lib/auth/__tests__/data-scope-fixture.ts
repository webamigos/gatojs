import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";

export const requestsConfig: GatoConfig = {
  security: { requestTenantGuard: "error" },
  organizationRoles: {
    auditor: {
      base: "member",
      label: { en: "Auditor", pl: "Audytor" },
      permissions: ["requests.view-all"],
    },
    clerk: {
      base: "member",
      label: { en: "Clerk", pl: "Referent" },
      permissions: ["requests.approve"],
    },
  },
};

export const requestsModules: ModuleDef[] = [
  {
    key: "requests",
    nav: [],
    routePrefixes: ["/requests"],
    permissions: {
      "requests.view-all": {
        defaultRoles: ["owner"],
        labelKey: "permission-view-all",
      },
      "requests.approve": {
        defaultRoles: ["owner"],
        labelKey: "permission-approve",
      },
    },
  },
];
