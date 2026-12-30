// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "../define-module";

vi.mock("@/gato.config", async () => ({
  default: (await import("@/shared/lib/auth/__tests__/member-role-fixture")).F,
}));
vi.mock("@/server-registry.generated", async () => ({
  gatoConfig: (await import("@/shared/lib/auth/__tests__/member-role-fixture"))
    .F,
}));
vi.mock("@/modules.data.generated", async () => {
  const { applyGatoConfig } = await import("../gato-config");
  const { F, fixtureModules } =
    await import("@/shared/lib/auth/__tests__/member-role-fixture");
  return { modules: applyGatoConfig(fixtureModules, F) };
});
vi.mock("@/modules.client.generated", async () => ({
  authClientPlugins: [],
  gatoBranding: {},
  clientModules: (await import("@/modules.data.generated")).modules,
}));

import { getNavEntries } from "../nav";

const filesModule: ModuleDef = {
  key: "uploads",
  nav: [
    {
      id: "uploads.list",
      href: "/files",
      labelKey: "nav",
      icon: "folder",
      order: 20,
    },
    {
      id: "uploads.all",
      href: "/files/all",
      labelKey: "nav-all",
      icon: "files",
      order: 21,
      permission: "uploads.delete-others",
    },
  ],
  routePrefixes: ["/files"],
  permissions: {
    "uploads.delete-others": {
      defaultRoles: ["owner"],
      labelKey: "permission-delete-others",
    },
  },
};

describe("getNavEntries with the member role", () => {
  it("shows the permission item to an accountant", () => {
    const entries = getNavEntries(
      {
        userRole: "user",
        orgRole: "member",
        memberRole: "accountant",
        multiOrg: false,
      },
      [filesModule],
    );

    expect(entries).toEqual([
      {
        id: "uploads.list",
        href: "/files",
        labelPath: "uploads.nav",
        icon: "folder",
        order: 20,
      },
      {
        id: "uploads.all",
        href: "/files/all",
        labelPath: "uploads.nav-all",
        icon: "files",
        order: 21,
      },
    ]);
  });

  it("hides the permission item from a plain member", () => {
    const entries = getNavEntries(
      {
        userRole: "user",
        orgRole: "member",
        memberRole: "member",
        multiOrg: false,
      },
      [filesModule],
    );

    expect(entries.map((entry) => entry.href)).toEqual(["/files"]);
  });

  it("hides the permission item from a member context without a member role", () => {
    const entries = getNavEntries(
      { userRole: "user", orgRole: "member", multiOrg: false },
      [filesModule],
    );

    expect(entries.map((entry) => entry.href)).toEqual(["/files"]);
  });

  it("hides the permission item from a files-admin whose stored base does not match", () => {
    const entries = getNavEntries(
      {
        userRole: "user",
        orgRole: "member",
        memberRole: "files-admin",
        multiOrg: false,
      },
      [filesModule],
    );

    expect(entries.map((entry) => entry.href)).toEqual(["/files"]);
  });

  it("hides the permission item from an undeclared stored role", () => {
    const entries = getNavEntries(
      {
        userRole: "user",
        orgRole: "member",
        memberRole: "gone",
        multiOrg: false,
      },
      [filesModule],
    );

    expect(entries.map((entry) => entry.href)).toEqual(["/files"]);
  });

  it("shows the permission item to a files-admin", () => {
    const entries = getNavEntries(
      {
        userRole: "user",
        orgRole: "admin",
        memberRole: "files-admin",
        multiOrg: false,
      },
      [filesModule],
    );

    expect(entries.map((entry) => entry.href)).toEqual([
      "/files",
      "/files/all",
    ]);
  });
});
