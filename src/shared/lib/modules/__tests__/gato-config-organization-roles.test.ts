import { describe, expect, it } from "vitest";
import organizationsModule from "@/features/organizations/module";
import { uploadsFixtureModule as uploadsModule } from "@/test/fixtures/uploads-module";
import usersModule from "@/features/users/module";
import type { OrgRole } from "@/shared/lib/auth/roles";
import type { ModuleDef } from "../define-module";
import {
  applyGatoConfig,
  GatoConfigError,
  gatoConfigProblems,
  type GatoConfig,
} from "../gato-config";

type RoleDeclaration = NonNullable<GatoConfig["organizationRoles"]>[string];

const F_ROLES: Record<string, RoleDeclaration> = {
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
};

const F: GatoConfig = {
  modules: { uploads: { permissions: { "uploads.delete-others": ["owner"] } } },
  organizationRoles: F_ROLES,
};

function shippedModules(): ModuleDef[] {
  return [organizationsModule, uploadsModule, usersModule];
}

function problemsOf(run: () => unknown): readonly string[] {
  try {
    run();
  } catch (error) {
    if (error instanceof GatoConfigError) {
      return error.problems;
    }
    throw error;
  }
  return [];
}

const ownerBasedAccountant: GatoConfig = {
  organizationRoles: {
    ...F_ROLES,
    accountant: {
      ...F_ROLES.accountant!,
      base: "owner" as RoleDeclaration["base"],
    },
  },
};

describe("gatoConfigProblems with organization roles", () => {
  it("accepts config F", () => {
    expect(gatoConfigProblems(shippedModules(), F)).toEqual([]);
  });

  it("reports a role whose base is not member or admin", () => {
    expect(
      gatoConfigProblems(shippedModules(), ownerBasedAccountant),
    ).toContain(
      'organizationRoles.accountant.base: must be "member" or "admin"',
    );
  });

  it("checks role names in a module permission override", () => {
    expect(
      gatoConfigProblems(shippedModules(), {
        ...F,
        modules: {
          uploads: {
            permissions: {
              "uploads.delete-others": ["accountant"] as unknown as OrgRole[],
            },
          },
        },
      }),
    ).toContain(
      "modules.uploads.permissions.uploads.delete-others: accountant is not a built-in role; grant it in organizationRoles.accountant.permissions",
    );
  });

  it("reports an unknown role in a module permission override", () => {
    expect(
      gatoConfigProblems(shippedModules(), {
        ...F,
        modules: {
          uploads: {
            permissions: {
              "uploads.delete-others": ["boss"] as unknown as OrgRole[],
            },
          },
        },
      }),
    ).toContain(
      "modules.uploads.permissions.uploads.delete-others: unknown role: boss",
    );
  });

  it("checks role names in module access multiOrgRoles", () => {
    expect(
      gatoConfigProblems(shippedModules(), {
        ...F,
        modules: {
          users: {
            access: {
              multiOrgRoles: ["office-admin"] as unknown as OrgRole[],
            },
          },
        },
      }),
    ).toContain(
      "modules.users.access.multiOrgRoles: office-admin is not a built-in role; module access uses built-in roles and a custom role passes through its base",
    );
  });

  it("checks role names in module access roles", () => {
    expect(
      gatoConfigProblems(shippedModules(), {
        ...F,
        modules: {
          users: {
            access: { roles: ["office-admin"] as unknown as OrgRole[] },
          },
        },
      }),
    ).toContain(
      "modules.users.access.roles: office-admin is not a built-in role; module access uses built-in roles and a custom role passes through its base",
    );
  });

  it("checks the permission keys of every module", () => {
    const invoices: ModuleDef = {
      key: "invoices",
      nav: [],
      routePrefixes: [],
      permissions: {
        "Invoices.Issue": { defaultRoles: ["owner"], labelKey: "issue" },
      },
    };

    expect(gatoConfigProblems([...shippedModules(), invoices], {})).toContain(
      "modules invoices: permission key Invoices.Issue is not <resource>.<action> in lowercase kebab-case",
    );
  });

  it("keeps accepting built-in role overrides", () => {
    expect(
      gatoConfigProblems(shippedModules(), {
        modules: {
          uploads: {
            permissions: { "uploads.delete-others": ["owner", "member"] },
          },
          users: { access: { multiOrgRoles: ["owner", "admin"] } },
        },
      }),
    ).toEqual([]);
  });
});

describe("applyGatoConfig with organization roles", () => {
  it("throws GatoConfigError naming a role whose base is owner", () => {
    expect(
      problemsOf(() => applyGatoConfig(shippedModules(), ownerBasedAccountant)),
    ).toContain(
      'organizationRoles.accountant.base: must be "member" or "admin"',
    );
  });

  it("applies config F without a problem", () => {
    expect(problemsOf(() => applyGatoConfig(shippedModules(), F))).toEqual([]);
  });
});
