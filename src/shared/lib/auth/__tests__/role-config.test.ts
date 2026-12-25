import { describe, expect, it } from "vitest";
import organizationsModule from "@/features/organizations/module";
import { uploadsFixtureModule as uploadsModule } from "@/test/fixtures/uploads-module";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import {
  organizationRolesProblems,
  permissionKeyProblems,
  roleNameProblems,
} from "../role-config";
import type { OrgRole } from "../roles";

type RoleDeclaration = NonNullable<GatoConfig["organizationRoles"]>[string];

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

const PROJECT_LOCALES = ["pl", "en"] as const;

const shippedModules: readonly ModuleDef[] = [
  organizationsModule,
  uploadsModule,
];

const accountant: RoleDeclaration = {
  base: "member",
  label: { en: "Accountant", pl: "Księgowy" },
  permissions: ["uploads.delete-others"],
};

function withRoles(roles: Record<string, RoleDeclaration>): GatoConfig {
  return { organizationRoles: roles };
}

function withAccountant(changes: Partial<RoleDeclaration>): GatoConfig {
  return withRoles({ accountant: { ...accountant, ...changes } });
}

function problemsOf(config: GatoConfig): string[] {
  return organizationRolesProblems(config, shippedModules, PROJECT_LOCALES);
}

function rolesNamed(count: number): Record<string, RoleDeclaration> {
  return Object.fromEntries(
    Array.from({ length: count }, (_, index) => [
      `role-${index + 1}`,
      { base: "member", label: { en: "Role", pl: "Rola" }, permissions: [] },
    ]),
  );
}

function moduleWithPermissions(
  key: string,
  permissionKeys: string[],
): ModuleDef {
  return {
    key,
    nav: [],
    routePrefixes: [],
    permissions: Object.fromEntries(
      permissionKeys.map((permissionKey) => [
        permissionKey,
        { defaultRoles: ["owner"], labelKey: "permission" },
      ]),
    ),
  };
}

describe("organizationRolesProblems on valid configs", () => {
  it("reports nothing for an empty config", () => {
    expect(problemsOf({})).toEqual([]);
  });

  it("reports nothing for config F", () => {
    expect(problemsOf(F)).toEqual([]);
  });

  it("accepts a one-letter name and a 32-character name", () => {
    expect(
      problemsOf(
        withRoles({
          a: accountant,
          ["a".repeat(32)]: accountant,
          "a1-b": accountant,
        }),
      ),
    ).toEqual([]);
  });

  it("accepts exactly 20 custom roles", () => {
    expect(problemsOf(withRoles(rolesNamed(20)))).toEqual([]);
  });

  it("accepts a 1-character label and a 40-character label", () => {
    expect(
      problemsOf(withAccountant({ label: { en: "A", pl: "b".repeat(40) } })),
    ).toEqual([]);
  });

  it("requires labels only for the project locales it is given", () => {
    expect(
      organizationRolesProblems(
        withAccountant({ label: { en: "Accountant" } }),
        shippedModules,
        ["en"],
      ),
    ).toEqual([]);
  });

  it("accepts a role whose permission belongs to an enabled module", () => {
    expect(
      problemsOf({
        modules: { uploads: { enabled: true } },
        organizationRoles: { accountant },
      }),
    ).toEqual([]);
  });
});

describe("organizationRolesProblems on role names", () => {
  it.each([
    "Accountant",
    "a".repeat(33),
    "1accountant",
    "-accountant",
    "acc_ountant",
    "acc ountant",
    "x accountant",
    "accountant!",
    "",
  ])("rejects the name %j", (name) => {
    expect(problemsOf(withRoles({ [name]: accountant }))).toEqual([
      `organizationRoles.${name}: a role name is 1 to 32 characters: a lowercase letter, then lowercase letters, digits or hyphens`,
    ]);
  });

  it.each(["owner", "admin", "member"])(
    "rejects the built-in name %s",
    (name) => {
      expect(problemsOf(withRoles({ [name]: accountant }))).toEqual([
        `organizationRoles.${name}: owner, admin and member are built-in roles; change their permissions under modules.<module>.permissions`,
      ]);
    },
  );

  it.each(["user", "superadmin"])("rejects the global role name %s", (name) => {
    expect(problemsOf(withRoles({ [name]: accountant }))).toEqual([
      `organizationRoles.${name}: user and superadmin are global roles and cannot be organization roles`,
    ]);
  });

  it("rejects 21 custom roles", () => {
    expect(problemsOf(withRoles(rolesNamed(21)))).toEqual([
      "organizationRoles: at most 20 roles",
    ]);
  });
});

describe("organizationRolesProblems on a role's base", () => {
  it.each(["owner", "superadmin", "user", "Admin", ""])(
    "rejects the base %j",
    (base) => {
      expect(
        problemsOf(withAccountant({ base: base as RoleDeclaration["base"] })),
      ).toEqual([
        `organizationRoles.accountant.base: must be "member" or "admin"`,
      ]);
    },
  );

  it.each(["member", "admin"] as const)("accepts the base %s", (base) => {
    expect(problemsOf(withAccountant({ base }))).toEqual([]);
  });
});

describe("organizationRolesProblems on a role's ownerOnly flag", () => {
  it.each([
    ['the string "true"', "true" as unknown as RoleDeclaration["ownerOnly"]],
    ["false", false as unknown as RoleDeclaration["ownerOnly"]],
  ])("rejects ownerOnly set to %s", (_label, ownerOnly) => {
    expect(problemsOf(withAccountant({ ownerOnly }))).toEqual([
      "organizationRoles.accountant.ownerOnly: must be true or left out",
    ]);
  });

  it("accepts ownerOnly set to true", () => {
    expect(problemsOf(withAccountant({ ownerOnly: true }))).toEqual([]);
  });

  it("accepts a role without ownerOnly", () => {
    expect(problemsOf(withRoles({ accountant }))).toEqual([]);
  });
});

describe("organizationRolesProblems on a role's permissions", () => {
  it("rejects a permission no module declares", () => {
    expect(
      problemsOf(
        withAccountant({
          permissions: ["invoices.void"] as RoleDeclaration["permissions"],
        }),
      ),
    ).toEqual([
      "organizationRoles.accountant.permissions: unknown permission: invoices.void",
    ]);
  });

  it("rejects a permission listed twice", () => {
    expect(
      problemsOf(
        withAccountant({
          permissions: ["uploads.delete-others", "uploads.delete-others"],
        }),
      ),
    ).toEqual([
      "organizationRoles.accountant.permissions: duplicate permission: uploads.delete-others",
    ]);
  });

  it("rejects a permission of a disabled module", () => {
    expect(
      problemsOf({
        modules: { uploads: { enabled: false } },
        organizationRoles: { accountant },
      }),
    ).toEqual([
      "organizationRoles.accountant.permissions: uploads.delete-others belongs to the disabled module uploads",
    ]);
  });
});

describe("organizationRolesProblems on a role's label", () => {
  it("requires a label for every project locale", () => {
    expect(problemsOf(withAccountant({ label: { en: "Accountant" } }))).toEqual(
      [
        "organizationRoles.accountant.label.pl: a label is required for every project locale",
      ],
    );
  });

  it("requires a label for every project locale when the label is empty", () => {
    expect(problemsOf(withAccountant({ label: {} }))).toEqual([
      "organizationRoles.accountant.label.pl: a label is required for every project locale",
      "organizationRoles.accountant.label.en: a label is required for every project locale",
    ]);
  });

  it("rejects a label for a locale outside the project", () => {
    expect(
      problemsOf(
        withAccountant({
          label: {
            en: "Accountant",
            pl: "Księgowy",
            "not-a-locale": "Accountant",
          } as RoleDeclaration["label"],
        }),
      ),
    ).toEqual([
      "organizationRoles.accountant.label.not-a-locale: not-a-locale is not a project locale",
    ]);
  });

  it.each(["  ", "", "a".repeat(41)])("rejects the label %j", (text) => {
    expect(
      problemsOf(withAccountant({ label: { en: text, pl: "Księgowy" } })),
    ).toEqual([
      "organizationRoles.accountant.label.en: a label is 1 to 40 characters",
    ]);
  });
});

describe("roleNameProblems", () => {
  const permissionPath = "modules.uploads.permissions.uploads.delete-others";

  it("accepts the built-in roles", () => {
    expect(
      roleNameProblems(permissionPath, ["owner", "admin", "member"], F),
    ).toEqual([]);
  });

  it("accepts a missing role list", () => {
    expect(roleNameProblems(permissionPath, undefined, F)).toEqual([]);
  });

  it("points a custom role in a permission override to its own definition", () => {
    expect(roleNameProblems(permissionPath, ["accountant"], F)).toEqual([
      "modules.uploads.permissions.uploads.delete-others: accountant is not a built-in role; grant it in organizationRoles.accountant.permissions",
    ]);
  });

  it("rejects an undeclared role in a permission override", () => {
    expect(roleNameProblems(permissionPath, ["boss"], F)).toEqual([
      "modules.uploads.permissions.uploads.delete-others: unknown role: boss",
    ]);
  });

  it("rejects an undeclared role in a permission override without custom roles", () => {
    expect(roleNameProblems(permissionPath, ["boss"], {})).toEqual([
      "modules.uploads.permissions.uploads.delete-others: unknown role: boss",
    ]);
  });

  it("rejects a global role in a permission override", () => {
    expect(roleNameProblems(permissionPath, ["superadmin"], F)).toEqual([
      "modules.uploads.permissions.uploads.delete-others: unknown role: superadmin",
    ]);
  });

  it("explains that module access uses built-in roles for multiOrgRoles", () => {
    expect(
      roleNameProblems(
        "modules.users.access.multiOrgRoles",
        ["office-admin"],
        F,
      ),
    ).toEqual([
      "modules.users.access.multiOrgRoles: office-admin is not a built-in role; module access uses built-in roles and a custom role passes through its base",
    ]);
  });

  it("explains that module access uses built-in roles for roles", () => {
    expect(
      roleNameProblems("modules.users.access.roles", ["office-admin"], F),
    ).toEqual([
      "modules.users.access.roles: office-admin is not a built-in role; module access uses built-in roles and a custom role passes through its base",
    ]);
  });

  it("reports every offending role in a list", () => {
    expect(
      roleNameProblems(
        permissionPath,
        ["owner", "boss", "accountant"] as unknown as OrgRole[],
        F,
      ),
    ).toEqual([
      "modules.uploads.permissions.uploads.delete-others: unknown role: boss",
      "modules.uploads.permissions.uploads.delete-others: accountant is not a built-in role; grant it in organizationRoles.accountant.permissions",
    ]);
  });
});

describe("permissionKeyProblems", () => {
  it("accepts the shipped modules", () => {
    expect(permissionKeyProblems(shippedModules)).toEqual([]);
  });

  it("accepts a module with several resources", () => {
    expect(
      permissionKeyProblems([
        moduleWithPermissions("invoices", [
          "invoices.issue",
          "invoices.void",
          "credit-notes.issue",
          "invoices2.export-csv",
        ]),
      ]),
    ).toEqual([]);
  });

  it.each([
    "Invoices.Issue",
    "invoices.Issue",
    "invoices",
    "invoices.issue.extra",
    "1nvoices.issue",
    "invoices.-issue",
    "invoices._issue",
    "invoices issue",
    ".issue",
    "invoices.",
    "x invoices.issue",
    "invoices.issue x",
  ])("rejects the key %j", (permissionKey) => {
    expect(
      permissionKeyProblems([
        moduleWithPermissions("invoices", [permissionKey]),
      ]),
    ).toEqual([
      `modules invoices: permission key ${permissionKey} is not <resource>.<action> in lowercase kebab-case`,
    ]);
  });

  it("rejects a resource declared by two modules", () => {
    expect(
      permissionKeyProblems([
        moduleWithPermissions("billing", ["invoices.issue"]),
        moduleWithPermissions("invoices", ["invoices.void"]),
      ]),
    ).toEqual([
      "permission resource invoices is declared by more than one module: billing, invoices",
    ]);
  });
});
