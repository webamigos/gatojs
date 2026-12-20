// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";

vi.mock("@/modules.data.generated", () => ({
  modules: [
    {
      key: "uploads",
      nav: [],
      routePrefixes: ["/uploads"],
      permissions: {
        "uploads.delete-others": {
          defaultRoles: ["owner", "admin"],
          labelKey: "permission-delete-others",
        },
      },
    },
  ],
}));

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { can, canAccessModule, UnknownPermissionError } from "../permissions";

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

const publicModule: ModuleDef = {
  key: "docs",
  nav: [],
  routePrefixes: ["/docs"],
  public: true,
};
const adminOnlyModule: ModuleDef = {
  key: "jobs",
  nav: [],
  routePrefixes: ["/jobs"],
  adminOnly: true,
  multiOrgRoles: ["owner"],
};
const rolesModule: ModuleDef = {
  key: "billing",
  nav: [],
  routePrefixes: ["/billing"],
  roles: ["owner"],
};

afterEach(() => {
  removeDevtoolsSink();
  vi.restoreAllMocks();
});

describe("can probe", () => {
  it("records a member denied by the default roles", () => {
    const records = captureRecords();

    const result = can(
      { userRole: "user", orgRole: "member" },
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
          memberRole: null,
          allowed: false,
          reason: "default-roles",
        },
      },
    ]);
  });

  it("records an owner allowed by the default roles", () => {
    const records = captureRecords();

    const result = can(
      { userRole: "user", orgRole: "owner" },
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
          orgRole: "owner",
          memberRole: null,
          allowed: true,
          reason: "default-roles",
        },
      },
    ]);
  });

  it("records a global admin without an organization role as allowed", () => {
    const records = captureRecords();

    const result = can(
      { userRole: "admin", orgRole: null },
      "uploads.delete-others",
    );

    expect(result).toBe(true);
    expect(records).toEqual([
      {
        kind: "permission",
        data: {
          source: "can",
          key: "uploads.delete-others",
          userRole: "admin",
          orgRole: null,
          memberRole: null,
          allowed: true,
          reason: "global-admin",
        },
      },
    ]);
  });

  it("records a superadmin as allowed through the global-admin reason", () => {
    const records = captureRecords();

    expect(
      can(
        { userRole: "superadmin", orgRole: "member" },
        "uploads.delete-others",
      ),
    ).toBe(true);
    expect(records[0]?.data).toMatchObject({
      allowed: true,
      reason: "global-admin",
    });
  });

  it("records a user without an organization role as denied", () => {
    const records = captureRecords();

    const result = can(
      { userRole: "user", orgRole: null },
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
          orgRole: null,
          memberRole: null,
          allowed: false,
          reason: "no-org-role",
        },
      },
    ]);
  });

  it("records an unknown permission and still throws it", () => {
    const records = captureRecords();

    expect(() =>
      can({ userRole: "admin", orgRole: "owner" }, "nope.nothing"),
    ).toThrow("unknown permission: nope.nothing");
    expect(records).toHaveLength(1);
    expect(records[0]?.kind).toBe("permission");
    expect(records[0]?.data).toMatchObject({
      source: "can",
      key: "nope.nothing",
      allowed: false,
      reason: "unknown-permission",
    });
  });

  it("still throws UnknownPermissionError for an unknown permission when the sink throws", () => {
    installDevtoolsSink(
      {
        record() {
          throw new Error("sink down");
        },
      },
      () => undefined,
    );

    expect(() =>
      can({ userRole: "user", orgRole: "member" }, "nope.nothing"),
    ).toThrow(UnknownPermissionError);
  });

  it("treats a prototype-named key as an unknown permission", () => {
    const records = captureRecords();

    expect(() =>
      can({ userRole: "admin", orgRole: "owner" }, "toString"),
    ).toThrow("unknown permission: toString");
    expect(records[0]?.data).toMatchObject({
      allowed: false,
      reason: "unknown-permission",
    });
  });

  it("returns identical results with a recording sink, a throwing sink and no sink", () => {
    const cases = [
      [{ userRole: "user", orgRole: "member" }, false],
      [{ userRole: "user", orgRole: "owner" }, true],
      [{ userRole: "admin", orgRole: null }, true],
      [{ userRole: "user", orgRole: null }, false],
    ] as const;
    const outcomes = (): boolean[] =>
      cases.map(([context]) => can(context, "uploads.delete-others"));

    const withoutSink = outcomes();
    captureRecords();
    const withRecording = outcomes();
    installDevtoolsSink(
      {
        record() {
          throw Object.create(null);
        },
      },
      () => {
        throw new Error("onError down");
      },
    );
    const withThrowing = outcomes();

    expect(withoutSink).toEqual([false, true, true, false]);
    expect(withRecording).toEqual([false, true, true, false]);
    expect(withThrowing).toEqual([false, true, true, false]);
  });

  it("a sink that mutates the recorded data does not change the decision", () => {
    installDevtoolsSink(
      {
        record(_kind, data) {
          const mutable = data as Record<string, unknown>;
          mutable.allowed = true;
          mutable.orgRole = "owner";
        },
      },
      () => undefined,
    );

    expect(
      can({ userRole: "user", orgRole: "member" }, "uploads.delete-others"),
    ).toBe(false);
    expect(
      can({ userRole: "user", orgRole: "member" }, "uploads.delete-others"),
    ).toBe(false);
  });

  it("reads no clock and builds nothing without a sink", () => {
    const now = vi.spyOn(performance, "now");
    const dateNow = vi.spyOn(Date, "now");

    can({ userRole: "user", orgRole: "member" }, "uploads.delete-others");
    expect(() =>
      can({ userRole: "user", orgRole: null }, "nope.nothing"),
    ).toThrow("unknown permission: nope.nothing");

    expect(now).not.toHaveBeenCalled();
    expect(dateNow).not.toHaveBeenCalled();
  });

  it("records copies: mutating a context after the call does not alter the record", () => {
    const records = captureRecords();
    const context = { userRole: "user", orgRole: "member" } as const;

    can(context, "uploads.delete-others");
    const recorded = records[0]?.data;

    expect(recorded).not.toBe(context);
    expect(recorded).toEqual({
      source: "can",
      key: "uploads.delete-others",
      userRole: "user",
      orgRole: "member",
      memberRole: null,
      allowed: false,
      reason: "default-roles",
    });
  });
});

describe("canAccessModule probe", () => {
  it("records a public module for a user viewer as module-public", () => {
    const records = captureRecords();

    const result = canAccessModule(publicModule, {
      userRole: "user",
      orgRole: "member",
      multiOrg: false,
    });

    expect(result).toBe(true);
    expect(records).toEqual([
      {
        kind: "permission",
        data: {
          source: "canAccessModule",
          key: "docs",
          userRole: "user",
          orgRole: "member",
          memberRole: null,
          allowed: true,
          reason: "module-public",
        },
      },
    ]);
  });

  it("records a global admin as global-admin even on an adminOnly module", () => {
    const records = captureRecords();

    const result = canAccessModule(adminOnlyModule, {
      userRole: "admin",
      orgRole: null,
      multiOrg: false,
    });

    expect(result).toBe(true);
    expect(records[0]?.data).toEqual({
      source: "canAccessModule",
      key: "jobs",
      userRole: "admin",
      orgRole: null,
      memberRole: null,
      allowed: true,
      reason: "global-admin",
    });
  });

  it("records a member on an adminOnly module without multiOrg as admin-only and denied", () => {
    const records = captureRecords();

    const result = canAccessModule(adminOnlyModule, {
      userRole: "user",
      orgRole: "member",
      multiOrg: false,
    });

    expect(result).toBe(false);
    expect(records).toEqual([
      {
        kind: "permission",
        data: {
          source: "canAccessModule",
          key: "jobs",
          userRole: "user",
          orgRole: "member",
          memberRole: null,
          allowed: false,
          reason: "admin-only",
        },
      },
    ]);
  });

  it("records an owner on an adminOnly module with multiOrg as multi-org-roles and allowed", () => {
    const records = captureRecords();

    const result = canAccessModule(adminOnlyModule, {
      userRole: "user",
      orgRole: "owner",
      multiOrg: true,
    });

    expect(result).toBe(true);
    expect(records[0]?.data).toEqual({
      source: "canAccessModule",
      key: "jobs",
      userRole: "user",
      orgRole: "owner",
      memberRole: null,
      allowed: true,
      reason: "multi-org-roles",
    });
  });

  it("records a member outside multiOrgRoles with multiOrg as denied", () => {
    const records = captureRecords();

    const result = canAccessModule(adminOnlyModule, {
      userRole: "user",
      orgRole: "member",
      multiOrg: true,
    });

    expect(result).toBe(false);
    expect(records[0]?.data).toMatchObject({ allowed: false });
  });

  it("records a role outside a roles module as module-roles and denied", () => {
    const records = captureRecords();

    const result = canAccessModule(rolesModule, {
      userRole: "user",
      orgRole: "member",
      multiOrg: false,
    });

    expect(result).toBe(false);
    expect(records[0]?.data).toEqual({
      source: "canAccessModule",
      key: "billing",
      userRole: "user",
      orgRole: "member",
      memberRole: null,
      allowed: false,
      reason: "module-roles",
    });
  });

  it("records a role inside a roles module as module-roles and allowed", () => {
    const records = captureRecords();

    const result = canAccessModule(rolesModule, {
      userRole: "user",
      orgRole: "owner",
      multiOrg: false,
    });

    expect(result).toBe(true);
    expect(records[0]?.data).toMatchObject({
      allowed: true,
      reason: "module-roles",
    });
  });

  it("records an adminOnly module without multiOrgRoles under multiOrg as denied", () => {
    const records = captureRecords();

    const result = canAccessModule(
      { key: "audit", nav: [], routePrefixes: ["/audit"], adminOnly: true },
      { userRole: "user", orgRole: "owner", multiOrg: true },
    );

    expect(result).toBe(false);
    expect(records[0]?.data).toEqual({
      source: "canAccessModule",
      key: "audit",
      userRole: "user",
      orgRole: "owner",
      memberRole: null,
      allowed: false,
      reason: "multi-org-roles",
    });
  });

  it("denies a user without an organization role on a non-public module", () => {
    const records = captureRecords();

    const result = canAccessModule(rolesModule, {
      userRole: "user",
      orgRole: null,
      multiOrg: false,
    });

    expect(result).toBe(false);
    expect(records[0]?.data).toEqual({
      source: "canAccessModule",
      key: "billing",
      userRole: "user",
      orgRole: null,
      memberRole: null,
      allowed: false,
      reason: "no-org-role",
    });
  });

  it("returns identical decisions with a recording sink, a throwing sink and no sink", () => {
    const run = (): boolean[] => [
      canAccessModule(publicModule, {
        userRole: "user",
        orgRole: "member",
        multiOrg: false,
      }),
      canAccessModule(adminOnlyModule, {
        userRole: "user",
        orgRole: "member",
        multiOrg: false,
      }),
      canAccessModule(adminOnlyModule, {
        userRole: "user",
        orgRole: "owner",
        multiOrg: true,
      }),
      canAccessModule(rolesModule, {
        userRole: "user",
        orgRole: "member",
        multiOrg: false,
      }),
      canAccessModule(adminOnlyModule, {
        userRole: "admin",
        orgRole: null,
        multiOrg: false,
      }),
    ];

    const withoutSink = run();
    captureRecords();
    const withRecording = run();
    installDevtoolsSink(
      {
        record() {
          throw Object.create(null);
        },
      },
      () => undefined,
    );
    const withThrowing = run();

    expect(withoutSink).toEqual([true, false, true, false, true]);
    expect(withRecording).toEqual([true, false, true, false, true]);
    expect(withThrowing).toEqual([true, false, true, false, true]);
  });

  it("a sink that mutates the recorded data does not flip a denial", () => {
    installDevtoolsSink(
      {
        record(_kind, data) {
          (data as Record<string, unknown>).allowed = true;
        },
      },
      () => undefined,
    );

    expect(
      canAccessModule(adminOnlyModule, {
        userRole: "user",
        orgRole: "member",
        multiOrg: false,
      }),
    ).toBe(false);
  });

  it("reads no clock without a sink", () => {
    const now = vi.spyOn(performance, "now");

    canAccessModule(adminOnlyModule, {
      userRole: "user",
      orgRole: "member",
      multiOrg: false,
    });

    expect(now).not.toHaveBeenCalled();
  });
});
