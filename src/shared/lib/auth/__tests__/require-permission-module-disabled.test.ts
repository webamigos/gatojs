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
      modules: { uploads: { enabled: false } },
      organizationRoles: {
        accountant: {
          base: "member" as const,
          label: { en: "Accountant", pl: "Księgowy" },
          permissions: [],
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
  mockNotFound.mockClear();
  mockRedirect.mockClear();
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("requirePermission when the module that declares the key is disabled", () => {
  it("calls notFound for an owner on uploads.delete-others", async () => {
    asContext("owner", "owner");

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(mockNotFound).toHaveBeenCalledTimes(1);
  });

  it("records the denial with reason module-unknown", async () => {
    asContext("owner", "owner");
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
        orgRole: "owner",
        memberRole: "owner",
        allowed: false,
        reason: "module-unknown",
      },
    });
    expect(entries.filter((entry) => entry.data.allowed === true)).toEqual([]);
  });

  it("calls notFound for an accountant on uploads.delete-others", async () => {
    asContext("member", "accountant");

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });

  it("calls notFound for a global superadmin on uploads.delete-others", async () => {
    asContext("owner", "owner", "superadmin");

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });

  it("still returns the context for a permission of an enabled module", async () => {
    asContext("admin", "admin");

    await expect(
      requirePermission("organizations.manage-settings"),
    ).resolves.toMatchObject({ userId: "u1", orgRole: "admin" });
    expect(mockNotFound).not.toHaveBeenCalled();
  });
});

describe("checkPermission when the module that declares the key is disabled", () => {
  it("returns null for an owner without calling notFound", async () => {
    asContext("owner", "owner");

    await expect(checkPermission("uploads.delete-others")).resolves.toBeNull();
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it("returns null for a global admin", async () => {
    asContext("member", "member", "admin");

    await expect(checkPermission("uploads.delete-others")).resolves.toBeNull();
  });
});
