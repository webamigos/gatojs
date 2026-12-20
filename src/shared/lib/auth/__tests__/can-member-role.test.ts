// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => ({
  default: (await import("./member-role-fixture")).F,
}));
vi.mock("@/server-registry.generated", async () => ({
  gatoConfig: (await import("./member-role-fixture")).F,
}));
vi.mock("@/modules.data.generated", async () => {
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const { F, fixtureModules } = await import("./member-role-fixture");
  return { modules: applyGatoConfig(fixtureModules, F) };
});
vi.mock("@/modules.client.generated", async () => ({
  authClientPlugins: [],
  gatoBranding: {},
  clientModules: (await import("@/modules.data.generated")).modules,
}));

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import {
  can,
  UnknownPermissionError,
  type PermissionContext,
} from "../permissions";

interface Captured {
  kind: string;
  data: Record<string, unknown>;
}

function captureRecords(): Captured[] {
  const records: Captured[] = [];
  installDevtoolsSink(
    {
      record(kind, data) {
        records.push({ kind, data: data as Record<string, unknown> });
      },
    },
    () => undefined,
  );
  return records;
}

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

afterEach(() => {
  removeDevtoolsSink();
});

describe("can with a custom role that grants a permission", () => {
  it("allows an accountant uploads.delete-others through the role grant", () => {
    const records = captureRecords();

    const result = can(
      { userRole: "user", orgRole: "member", memberRole: "accountant" },
      "uploads.delete-others",
    );

    expect(result).toBe(true);
    expect(records).toEqual([
      {
        kind: "permission",
        data: {
          source: "can",
          key: "uploads.delete-others",
          userRole: "user",
          orgRole: "member",
          memberRole: "accountant",
          allowed: true,
          reason: "role-grant",
        },
      },
    ]);
  });

  it("allows a files-admin uploads.delete-others, which the overridden default roles keep from admin", () => {
    expect(
      can(
        { userRole: "user", orgRole: "admin", memberRole: "files-admin" },
        "uploads.delete-others",
      ),
    ).toBe(true);
  });

  it("refuses a plain member uploads.delete-others by the default roles", () => {
    const records = captureRecords();

    const result = can(
      { userRole: "user", orgRole: "member", memberRole: "member" },
      "uploads.delete-others",
    );

    expect(result).toBe(false);
    expect(records).toEqual([
      {
        kind: "permission",
        data: {
          source: "can",
          key: "uploads.delete-others",
          userRole: "user",
          orgRole: "member",
          memberRole: "member",
          allowed: false,
          reason: "default-roles",
        },
      },
    ]);
  });

  it("refuses an accountant organizations.manage-settings, which the role does not grant", () => {
    expect(
      can(
        { userRole: "user", orgRole: "member", memberRole: "accountant" },
        "organizations.manage-settings",
      ),
    ).toBe(false);
  });
});

describe("can with a custom role built on admin without extra grants", () => {
  it("allows an office-admin organizations.manage-settings by the default roles", () => {
    const records = captureRecords();

    expect(
      can(
        { userRole: "user", orgRole: "admin", memberRole: "office-admin" },
        "organizations.manage-settings",
      ),
    ).toBe(true);
    expect(records[0]?.data).toMatchObject({
      allowed: true,
      reason: "default-roles",
      memberRole: "office-admin",
    });
  });

  it("refuses an office-admin uploads.delete-others", () => {
    expect(
      can(
        { userRole: "user", orgRole: "admin", memberRole: "office-admin" },
        "uploads.delete-others",
      ),
    ).toBe(false);
  });

  it("refuses a trusted-admin uploads.delete-others", () => {
    expect(
      can(
        { userRole: "user", orgRole: "admin", memberRole: "trusted-admin" },
        "uploads.delete-others",
      ),
    ).toBe(false);
  });
});

describe("can when the member role does not match the organization role", () => {
  it("refuses files-admin grants to a context whose organization role is member", () => {
    const records = captureRecords();

    expect(
      can(
        { userRole: "user", orgRole: "member", memberRole: "files-admin" },
        "uploads.delete-others",
      ),
    ).toBe(false);
    expect(records[0]?.data).toMatchObject({
      allowed: false,
      reason: "default-roles",
    });
  });

  it("refuses accountant grants to a context whose organization role is admin", () => {
    expect(
      can(
        { userRole: "user", orgRole: "admin", memberRole: "accountant" },
        "uploads.delete-others",
      ),
    ).toBe(false);
  });
});

describe("can without a member role", () => {
  it("refuses a member uploads.delete-others when the context has no memberRole", () => {
    expect(
      can({ userRole: "user", orgRole: "member" }, "uploads.delete-others"),
    ).toBe(false);
  });

  it("refuses a member uploads.delete-others when memberRole is null", () => {
    expect(
      can(
        { userRole: "user", orgRole: "member", memberRole: null },
        "uploads.delete-others",
      ),
    ).toBe(false);
  });

  it("records memberRole null when the context has none", () => {
    const records = captureRecords();

    can({ userRole: "user", orgRole: "owner" }, "uploads.delete-others");

    expect(records).toEqual([
      {
        kind: "permission",
        data: {
          source: "can",
          key: "uploads.delete-others",
          userRole: "user",
          orgRole: "owner",
          memberRole: null,
          allowed: true,
          reason: "default-roles",
        },
      },
    ]);
  });
});

describe("can with an undeclared member role", () => {
  it("refuses an undeclared role uploads.delete-others", () => {
    expect(
      can(
        { userRole: "user", orgRole: "member", memberRole: "gone" },
        "uploads.delete-others",
      ),
    ).toBe(false);
  });

  it("keeps the member default roles for an undeclared role acting as member", () => {
    const records = captureRecords();

    expect(
      can(
        { userRole: "user", orgRole: "member", memberRole: "gone" },
        "reports.view",
      ),
    ).toBe(true);
    expect(records[0]?.data).toMatchObject({
      allowed: true,
      reason: "default-roles",
      memberRole: "gone",
    });
  });

  it("keeps the member default roles for a custom role built on member", () => {
    expect(
      can(
        { userRole: "user", orgRole: "member", memberRole: "accountant" },
        "reports.view",
      ),
    ).toBe(true);
  });

  it.each(["Accountant", "accountant,member", " accountant", "admin,member"])(
    "refuses uploads.delete-others to the undeclared role %j",
    (memberRole) => {
      expect(
        can(
          { userRole: "user", orgRole: "member", memberRole },
          "uploads.delete-others",
        ),
      ).toBe(false);
    },
  );

  test.prop([
    fc.string().filter((name) => !["accountant", "files-admin"].includes(name)),
    fc.constantFrom<"member" | "admin">("member", "admin"),
  ])(
    "never grants uploads.delete-others to a member or admin through any other role name",
    (memberRole, orgRole) => {
      expect(
        can({ userRole: "user", orgRole, memberRole }, "uploads.delete-others"),
      ).toBe(false);
    },
  );
});

describe("can without an organization role", () => {
  it("refuses an accountant without an organization role as no-org-role", () => {
    const records = captureRecords();

    expect(
      can(
        { userRole: "user", orgRole: null, memberRole: "accountant" },
        "uploads.delete-others",
      ),
    ).toBe(false);
    expect(records).toEqual([
      {
        kind: "permission",
        data: {
          source: "can",
          key: "uploads.delete-others",
          userRole: "user",
          orgRole: null,
          memberRole: "accountant",
          allowed: false,
          reason: "no-org-role",
        },
      },
    ]);
  });

  it("allows a global admin without an organization role as global-admin", () => {
    const records = captureRecords();

    expect(
      can(
        { userRole: "admin", orgRole: null, memberRole: null },
        "uploads.delete-others",
      ),
    ).toBe(true);
    expect(records[0]?.data).toMatchObject({
      allowed: true,
      reason: "global-admin",
      memberRole: null,
    });
  });

  it("allows a superadmin without an organization role", () => {
    expect(
      can(
        { userRole: "superadmin", orgRole: null, memberRole: null },
        "uploads.delete-others",
      ),
    ).toBe(true);
  });
});

describe("can with an unknown permission and a member role", () => {
  it("throws unknown permission: invoices.nope after recording unknown-permission", () => {
    const records = captureRecords();
    const context: PermissionContext = {
      userRole: "user",
      orgRole: "member",
      memberRole: "accountant",
    };

    const error = thrownBy(() => can(context, "invoices.nope"));

    expect(error).toBeInstanceOf(UnknownPermissionError);
    expect((error as Error).message).toBe("unknown permission: invoices.nope");
    expect(records).toEqual([
      {
        kind: "permission",
        data: {
          source: "can",
          key: "invoices.nope",
          userRole: "user",
          orgRole: "member",
          memberRole: "accountant",
          allowed: false,
          reason: "unknown-permission",
        },
      },
    ]);
  });

  it("throws for a global admin with a member role too", () => {
    expect(() =>
      can(
        { userRole: "admin", orgRole: "admin", memberRole: "files-admin" },
        "invoices.nope",
      ),
    ).toThrow("unknown permission: invoices.nope");
  });
});
