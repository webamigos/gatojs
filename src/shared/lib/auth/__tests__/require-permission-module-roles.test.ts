// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetOrgContext, mockNotFound, mockRedirect, mockEnv, config } =
  vi.hoisted(() => ({
    mockGetOrgContext: vi.fn(),
    mockNotFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
    mockRedirect: vi.fn((args: unknown) => {
      throw Object.assign(new Error("NEXT_REDIRECT"), { args });
    }),
    mockEnv: { MULTI_ORG: false },
    config: {
      modules: {
        uploads: {
          access: { roles: ["owner" as const] },
          permissions: {
            "uploads.delete-others": ["owner" as const, "member" as const],
          },
        },
      },
      organizationRoles: {
        accountant: {
          base: "member" as const,
          label: { en: "Accountant", pl: "Księgowy" },
          permissions: ["uploads.delete-others"],
        },
      },
    },
  }));

vi.mock("next/navigation", () => ({ notFound: mockNotFound }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("../org-context", () => {
  class NoOrganizationError extends Error {}
  return { NoOrganizationError, getOrgContext: mockGetOrgContext };
});
vi.mock("@/gato.config", () => ({ default: config }));
vi.mock("@/server-registry.generated", () => ({ gatoConfig: config }));
vi.mock("@/modules.data.generated", async () => {
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const { fixtureModules } = await import("./member-role-fixture");
  return { modules: applyGatoConfig(fixtureModules, config) };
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
import { checkPermission, requirePermission } from "../require-permission";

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

function asContext(orgRole: string, memberRole: string, userRole = "user") {
  mockGetOrgContext.mockResolvedValue({
    userId: "u1",
    organizationId: "org-1",
    orgRole,
    memberRole,
    userRole,
    serviceMode: false,
    timezone: "UTC",
    impersonatedBy: null,
  });
}

beforeEach(() => {
  mockEnv.MULTI_ORG = false;
  mockNotFound.mockClear();
  mockRedirect.mockClear();
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("requirePermission when the module's access roles refuse the member", () => {
  it("calls notFound for a plain member although the permission's default roles name member", async () => {
    asContext("member", "member");

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(mockNotFound).toHaveBeenCalledTimes(1);
  });

  it("calls notFound for an accountant although the role grants the key", async () => {
    asContext("member", "accountant");

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });

  it("records the accountant's denial with reason module-roles", async () => {
    asContext("member", "accountant");
    const records = captureRecords();

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );

    const entries = records.filter(
      (record) => record.data.source === "requirePermission",
    );
    expect(entries).toContainEqual({
      kind: "permission",
      data: {
        source: "requirePermission",
        key: "uploads.delete-others",
        userRole: "user",
        orgRole: "member",
        memberRole: "accountant",
        allowed: false,
        reason: "module-roles",
      },
    });
    expect(entries.filter((entry) => entry.data.allowed === true)).toEqual([]);
  });

  it("returns the context of an owner, whom both the module and the permission admit", async () => {
    asContext("owner", "owner");

    await expect(
      requirePermission("uploads.delete-others"),
    ).resolves.toMatchObject({ userId: "u1", orgRole: "owner" });
  });

  it("returns the context of a global admin who is a plain member", async () => {
    asContext("member", "member", "admin");

    await expect(
      requirePermission("uploads.delete-others"),
    ).resolves.toMatchObject({ userRole: "admin" });
  });
});

describe("checkPermission when the module's access roles refuse the member", () => {
  it("returns null for an accountant", async () => {
    asContext("member", "accountant");

    await expect(checkPermission("uploads.delete-others")).resolves.toBeNull();
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it("returns the context of an owner", async () => {
    asContext("owner", "owner");

    await expect(
      checkPermission("uploads.delete-others"),
    ).resolves.toMatchObject({ orgRole: "owner" });
  });
});
