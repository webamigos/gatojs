import type { PermissionKey } from "@/extension-points.generated";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";

function declaredKey(key: string): PermissionKey {
  return key as PermissionKey;
}

export const DELETE_OTHERS = declaredKey("uploads.delete-others");

export const F: GatoConfig = {
  modules: { uploads: { permissions: { "uploads.delete-others": ["owner"] } } },
  organizationRoles: {
    accountant: {
      base: "member",
      label: { en: "Accountant", pl: "Księgowy" },
      permissions: ["uploads.delete-others"],
    },
    "office-admin": {
      base: "admin",
      label: { en: "Office admin", pl: "Administrator biura" },
      permissions: [],
    },
    "files-admin": {
      base: "admin",
      label: { en: "Files admin", pl: "Administrator plików" },
      permissions: ["uploads.delete-others"],
    },
    "trusted-admin": {
      base: "admin",
      label: { en: "Trusted admin", pl: "Zaufany administrator" },
      permissions: [],
      ownerOnly: true,
    },
  },
};

export const fixtureModules: ModuleDef[] = [
  {
    key: "organizations",
    nav: [],
    routePrefixes: ["/organization"],
    public: true,
    permissions: {
      "organizations.manage-settings": {
        defaultRoles: ["owner", "admin"],
        labelKey: "permission-manage-settings",
      },
    },
  },
  {
    key: "uploads",
    nav: [],
    routePrefixes: ["/files"],
    commands: ["uploads.remove-any"],
    permissions: {
      "uploads.delete-others": {
        defaultRoles: ["owner", "admin"],
        labelKey: "permission-delete-others",
      },
    },
  },
  {
    key: "reports",
    nav: [],
    routePrefixes: ["/reports"],
    permissions: {
      "reports.view": {
        defaultRoles: ["owner", "admin", "member"],
        labelKey: "permission-view",
      },
    },
  },
];
