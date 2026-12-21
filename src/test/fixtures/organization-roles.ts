import accountModule from "@/features/account/module";
import authModule from "@/features/auth/module";
import dashboardModule from "@/features/dashboard/module";
import devtoolsModule from "@/features/devtools/module";
import organizationsModule from "@/features/organizations/module";
import usersModule from "@/features/users/module";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import {
  applyGatoConfig,
  type GatoConfig,
} from "@/shared/lib/modules/gato-config";

// WHY: fixture F of the RBAC plan rebuilt on a core permission, so core tests keep F's
// permission sets (accountant and files-admin hold one that admin lacks) without an optional module.
export const ROLES_OF_F_ON_CORE: GatoConfig = {
  modules: {
    organizations: {
      permissions: { "organizations.manage-settings": ["owner"] },
    },
  },
  organizationRoles: {
    accountant: {
      base: "member",
      label: { en: "Accountant", pl: "Księgowy" },
      permissions: ["organizations.manage-settings"],
    },
    "office-admin": {
      base: "admin",
      label: { en: "Office admin", pl: "Administrator biura" },
      permissions: [],
    },
    "files-admin": {
      base: "admin",
      label: { en: "Files admin", pl: "Administrator plików" },
      permissions: ["organizations.manage-settings"],
    },
    "trusted-admin": {
      base: "admin",
      label: { en: "Trusted admin", pl: "Zaufany administrator" },
      permissions: [],
      ownerOnly: true,
    },
  },
};

export function coreModulesUnder(config: GatoConfig): ModuleDef[] {
  return applyGatoConfig(
    [
      accountModule,
      authModule,
      dashboardModule,
      devtoolsModule,
      organizationsModule,
      usersModule,
    ],
    config,
  );
}
