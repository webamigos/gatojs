import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import organizationsModule from "@/features/organizations/module";
import { uploadsFixtureModule as uploadsModule } from "@/test/fixtures/uploads-module";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import {
  buildRoleCatalog,
  isDeclaredRole,
  resolveMemberRole,
  roleNames,
  rolePermissions,
  type RoleCatalog,
} from "../role-catalog";
import type { OrgRole } from "../roles";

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

const shippedModules: readonly ModuleDef[] = [
  organizationsModule,
  uploadsModule,
];

const modulesUnderF: readonly ModuleDef[] = [
  organizationsModule,
  {
    ...uploadsModule,
    permissions: {
      "uploads.delete-others": {
        defaultRoles: ["owner"],
        labelKey: "permission-delete-others",
      },
    },
  },
];

function catalogF(): RoleCatalog {
  return buildRoleCatalog({ config: F, modules: modulesUnderF });
}

describe("buildRoleCatalog without custom roles", () => {
  const catalog = buildRoleCatalog({ config: {}, modules: shippedModules });

  it("lists only the built-in roles in order", () => {
    expect(roleNames(catalog)).toEqual(["owner", "admin", "member"]);
  });

  it("gives admin every shipped permission by their default roles", () => {
    expect(rolePermissions(catalog, "admin")).toEqual(
      new Set([
        "organizations.export-members",
        "organizations.manage-settings",
        "organizations.view-members",
        "uploads.delete-others",
      ]),
    );
  });

  it("gives owner every shipped permission", () => {
    expect(rolePermissions(catalog, "owner")).toEqual(
      new Set([
        "organizations.export-members",
        "organizations.manage-settings",
        "organizations.view-members",
        "uploads.delete-others",
      ]),
    );
  });

  it("gives member no permission", () => {
    expect(rolePermissions(catalog, "member")).toEqual(new Set());
  });
});

describe("buildRoleCatalog under config F", () => {
  it("lists built-in roles first, then custom roles in config order", () => {
    expect(roleNames(catalogF())).toEqual([
      "owner",
      "admin",
      "member",
      "accountant",
      "office-admin",
      "files-admin",
      "trusted-admin",
    ]);
  });

  it.each([
    [
      "owner",
      [
        "organizations.export-members",
        "organizations.manage-settings",
        "organizations.view-members",
        "uploads.delete-others",
      ],
    ],
    [
      "admin",
      [
        "organizations.export-members",
        "organizations.manage-settings",
        "organizations.view-members",
      ],
    ],
    ["member", []],
    ["accountant", ["uploads.delete-others"]],
    [
      "office-admin",
      [
        "organizations.export-members",
        "organizations.manage-settings",
        "organizations.view-members",
      ],
    ],
    [
      "files-admin",
      [
        "organizations.export-members",
        "organizations.manage-settings",
        "organizations.view-members",
        "uploads.delete-others",
      ],
    ],
    [
      "trusted-admin",
      [
        "organizations.export-members",
        "organizations.manage-settings",
        "organizations.view-members",
      ],
    ],
  ])("gives %s exactly the permissions of the F table", (role, expected) => {
    expect(rolePermissions(catalogF(), role)).toEqual(new Set(expected));
  });

  it("describes a custom role with its base, label and flags", () => {
    const accountant = catalogF().roles.find(
      (role) => role.name === "accountant",
    );

    expect(accountant).toMatchObject({
      name: "accountant",
      base: "member",
      builtIn: false,
      ownerOnly: false,
      label: { en: "Accountant", pl: "Księgowy" },
    });
  });

  it("marks an ownerOnly custom role as owner only", () => {
    const trusted = catalogF().roles.find(
      (role) => role.name === "trusted-admin",
    );

    expect(trusted).toMatchObject({
      name: "trusted-admin",
      base: "admin",
      builtIn: false,
      ownerOnly: true,
    });
  });

  it("marks a built-in role as built in with itself as base", () => {
    const admin = catalogF().roles.find((role) => role.name === "admin");

    expect(admin).toMatchObject({
      name: "admin",
      base: "admin",
      builtIn: true,
    });
  });

  it.each(["owner", "admin", "member"])(
    "describes the built-in role %s as built in, its own base and not owner only",
    (name) => {
      const role = catalogF().roles.find((entry) => entry.name === name);

      expect(role).toMatchObject({
        name,
        base: name,
        builtIn: true,
        ownerOnly: false,
      });
    },
  );

  it("gives an undeclared name an empty permission set", () => {
    expect(rolePermissions(catalogF(), "gone")).toEqual(new Set());
  });

  it("gives a prototype property name an empty permission set", () => {
    expect(rolePermissions(catalogF(), "constructor")).toEqual(new Set());
  });
});

describe("resolveMemberRole", () => {
  it.each([
    ["accountant", { name: "accountant", base: "member", known: true }],
    ["files-admin", { name: "files-admin", base: "admin", known: true }],
    ["trusted-admin", { name: "trusted-admin", base: "admin", known: true }],
    ["owner", { name: "owner", base: "owner", known: true }],
    ["admin", { name: "admin", base: "admin", known: true }],
    ["member", { name: "member", base: "member", known: true }],
  ])("resolves the declared role %s to its base", (stored, expected) => {
    expect(resolveMemberRole(catalogF(), stored)).toEqual(expected);
  });

  it.each([
    ["gone", { name: "gone", base: "member", known: false }],
    ["admin,member", { name: "admin,member", base: "member", known: false }],
    ["gone-admin", { name: "gone-admin", base: "member", known: false }],
    ["Accountant", { name: "Accountant", base: "member", known: false }],
    ["constructor", { name: "constructor", base: "member", known: false }],
    ["", { name: "", base: "member", known: false }],
  ])("treats the undeclared stored role %j as member", (stored, expected) => {
    expect(resolveMemberRole(catalogF(), stored)).toEqual(expected);
  });

  it("treats a missing stored role as an unknown member with an empty name", () => {
    expect(resolveMemberRole(catalogF(), null)).toEqual({
      name: "",
      base: "member",
      known: false,
    });
  });
});

describe("isDeclaredRole", () => {
  it.each(["trusted-admin", "accountant", "owner", "admin", "member"])(
    "accepts the declared role %s",
    (value) => {
      expect(isDeclaredRole(catalogF(), value)).toBe(true);
    },
  );

  it.each([
    "Trusted-admin",
    "TRUSTED-ADMIN",
    "gone",
    "admin,member",
    "accountant,admin",
    " accountant",
    "constructor",
    "",
    ["admin"],
    undefined,
    null,
    1,
  ])("rejects %j", (value) => {
    expect(isDeclaredRole(catalogF(), value)).toBe(false);
  });
});

const PERMISSION_KEYS = [
  "organizations.manage-settings",
  "uploads.delete-others",
] as const;

const builtInRoleArbitrary = fc.subarray<OrgRole>(["owner", "admin", "member"]);

const customRoleArbitrary = fc.record({
  base: fc.constantFrom<"member" | "admin">("member", "admin"),
  grants: fc.subarray([...PERMISSION_KEYS]),
});

const customNameArbitrary = fc
  .stringMatching(/^[a-z][a-z0-9-]{0,31}$/)
  .filter(
    (name) =>
      !["owner", "admin", "member", "user", "superadmin"].includes(name),
  );

const scenarioArbitrary = fc.record({
  manageSettingsRoles: builtInRoleArbitrary,
  deleteOthersRoles: builtInRoleArbitrary,
  roles: fc.uniqueArray(fc.tuple(customNameArbitrary, customRoleArbitrary), {
    maxLength: 20,
    selector: ([name]) => name,
  }),
});

describe("role catalog invariants", () => {
  test.prop([scenarioArbitrary])(
    "a custom role holds every permission of its base and its grants; owner holds only keys whose default roles include owner",
    ({ manageSettingsRoles, deleteOthersRoles, roles }) => {
      const defaultRoles: Record<string, OrgRole[]> = {
        "organizations.manage-settings": manageSettingsRoles,
        "uploads.delete-others": deleteOthersRoles,
      };
      const config: GatoConfig = {
        modules: {
          organizations: {
            permissions: {
              "organizations.manage-settings": manageSettingsRoles,
            },
          },
          uploads: {
            permissions: { "uploads.delete-others": deleteOthersRoles },
          },
        },
        organizationRoles: Object.fromEntries(
          roles.map(([name, role]) => [
            name,
            {
              base: role.base,
              label: { en: name, pl: name },
              permissions: role.grants,
            },
          ]),
        ),
      };
      const modules: ModuleDef[] = [
        {
          ...organizationsModule,
          permissions: {
            "organizations.manage-settings": {
              defaultRoles: manageSettingsRoles,
              labelKey: "permission-manage-settings",
            },
          },
        },
        {
          ...uploadsModule,
          permissions: {
            "uploads.delete-others": {
              defaultRoles: deleteOthersRoles,
              labelKey: "permission-delete-others",
            },
          },
        },
      ];
      const catalog = buildRoleCatalog({ config, modules });

      for (const [name, role] of roles) {
        const granted = rolePermissions(catalog, name);
        for (const key of rolePermissions(catalog, role.base)) {
          expect(granted.has(key)).toBe(true);
        }
        for (const key of role.grants) {
          expect(granted.has(key)).toBe(true);
        }
      }
      for (const key of rolePermissions(catalog, "owner")) {
        expect(defaultRoles[key]).toContain("owner");
      }
    },
  );
});
