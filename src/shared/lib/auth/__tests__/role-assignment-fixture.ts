import organizationsModule from "@/features/organizations/module";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { uploadsFixtureModule } from "@/test/fixtures/uploads-module";
import { buildRoleCatalog, type RoleCatalog } from "../role-catalog";
import { F } from "./member-role-fixture";

export const ROLE_NAMES_OF_F = [
  "owner",
  "admin",
  "member",
  "accountant",
  "office-admin",
  "files-admin",
  "trusted-admin",
] as const;

const modulesUnderF: readonly ModuleDef[] = [
  organizationsModule,
  {
    ...uploadsFixtureModule,
    permissions: {
      "uploads.delete-others": {
        defaultRoles: ["owner"],
        labelKey: "permission-delete-others",
      },
    },
  },
];

const modulesWithoutConfig: readonly ModuleDef[] = [
  organizationsModule,
  uploadsFixtureModule,
];

export function catalogUnderF(): RoleCatalog {
  return buildRoleCatalog({ config: F, modules: modulesUnderF });
}

export function catalogWithoutRoles(): RoleCatalog {
  return buildRoleCatalog({ config: {}, modules: modulesWithoutConfig });
}
