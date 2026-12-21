import type { GatoConfig } from "@/shared/lib/modules/gato-config";

export const ROLES_OF_F: GatoConfig = {
  organizationRoles: {
    accountant: {
      base: "member",
      label: { en: "Accountant", pl: "Księgowy" },
      permissions: [],
    },
    "office-admin": {
      base: "admin",
      label: { en: "Office admin", pl: "Administrator biura" },
      permissions: [],
    },
    "files-admin": {
      base: "admin",
      label: { en: "Files admin", pl: "Administrator plików" },
      permissions: [],
    },
    "trusted-admin": {
      base: "admin",
      label: { en: "Trusted admin", pl: "Zaufany administrator" },
      permissions: [],
      ownerOnly: true,
    },
  },
};
