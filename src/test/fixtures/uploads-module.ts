import type { ModuleDef } from "@/shared/lib/modules/define-module";

export const uploadsFixtureModule: ModuleDef = {
  key: "uploads",
  nav: [],
  routePrefixes: [],
  permissions: {
    "uploads.delete-others": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-delete-others",
    },
  },
};
