// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import {
  applyGatoConfig,
  type GatoConfig,
} from "@/shared/lib/modules/gato-config";
import { uploadsFixtureModule } from "@/test/fixtures/uploads-module";
import { buildSnapshot } from "../snapshot";

type SnapshotInput = Parameters<typeof buildSnapshot>[0];

const F: GatoConfig = {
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

const modulesUnderF: ModuleDef[] = [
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
    permissions: {
      "uploads.delete-others": {
        defaultRoles: ["owner"],
        labelKey: "permission-delete-others",
      },
    },
  },
];

function input(
  gatoConfig: GatoConfig,
  modules: ModuleDef[] = modulesUnderF,
): SnapshotInput {
  return {
    modules,
    gatoConfig,
    state: {
      gatoFormat: 7,
      modules: {
        core: { version: "0.61.4", manifest: { name: "core", env: [] } },
      },
      projectModules: {},
    },
    coreEnvNames: [],
    events: [],
    subscribers: [],
    slotContributions: [],
    mailTransports: [],
    processEnv: { NODE_ENV: "development", TARGET_ENV: "local" },
  };
}

function permissionsOf(gatoConfig: GatoConfig, key: string) {
  return buildSnapshot(input(gatoConfig)).modules.find(
    (entry) => entry.key === key,
  )?.permissions;
}

describe("buildSnapshot role grants", () => {
  it("lists the custom roles that declare a permission as grantedBy, without a role that only inherits from its base", () => {
    expect(permissionsOf(F, "uploads")).toEqual([
      {
        key: "uploads.delete-others",
        defaultRoles: ["owner"],
        grantedBy: ["accountant", "files-admin"],
      },
    ]);
  });

  it("leaves grantedBy empty for a permission that no custom role declares, even when admin-based roles inherit it", () => {
    expect(permissionsOf(F, "organizations")).toEqual([
      {
        key: "organizations.manage-settings",
        defaultRoles: ["owner", "admin"],
        grantedBy: [],
      },
    ]);
  });

  it("leaves grantedBy empty when the project declares no organization roles", () => {
    expect(permissionsOf({}, "uploads")).toEqual([
      {
        key: "uploads.delete-others",
        defaultRoles: ["owner"],
        grantedBy: [],
      },
    ]);
  });
});

describe("buildSnapshot organization roles", () => {
  it("lists every custom role with its base, its own permissions and ownerOnly", () => {
    expect(buildSnapshot(input(F)).organizationRoles).toEqual([
      {
        name: "accountant",
        base: "member",
        permissions: ["uploads.delete-others"],
        ownerOnly: false,
      },
      {
        name: "office-admin",
        base: "admin",
        permissions: [],
        ownerOnly: false,
      },
      {
        name: "files-admin",
        base: "admin",
        permissions: ["uploads.delete-others"],
        ownerOnly: false,
      },
      {
        name: "trusted-admin",
        base: "admin",
        permissions: [],
        ownerOnly: true,
      },
    ]);
  });

  it("lists no organization roles when the project declares none", () => {
    expect(buildSnapshot(input({})).organizationRoles).toEqual([]);
  });

  test.prop([
    fc.boolean(),
    fc.constantFrom("member" as const, "admin" as const),
  ])(
    "copies ownerOnly and base of a single declared role",
    (ownerOnly, base) => {
      const config: GatoConfig = {
        organizationRoles: {
          auditor: {
            base,
            label: { en: "Auditor" },
            permissions: [],
            ownerOnly,
          },
        },
      };
      expect(buildSnapshot(input(config)).organizationRoles).toEqual([
        { name: "auditor", base, permissions: [], ownerOnly },
      ]);
    },
  );
});

describe("buildSnapshot after the project config override", () => {
  it("shows the default roles overridden by the project config, not the module's own", () => {
    const modules = applyGatoConfig([uploadsFixtureModule], F);

    expect(
      buildSnapshot(input(F, modules)).modules.find(
        (entry) => entry.key === "uploads",
      )?.permissions,
    ).toEqual([
      {
        key: "uploads.delete-others",
        defaultRoles: ["owner"],
        grantedBy: ["accountant", "files-admin"],
      },
    ]);
  });
});
