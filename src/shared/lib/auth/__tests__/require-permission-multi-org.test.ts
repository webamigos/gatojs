// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetOrgContext, mockNotFound, mockRedirect, mockEnv } = vi.hoisted(
  () => ({
    mockGetOrgContext: vi.fn(),
    mockNotFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    }),
    mockRedirect: vi.fn((args: unknown) => {
      throw Object.assign(new Error("NEXT_REDIRECT"), { args });
    }),
    mockEnv: { MULTI_ORG: false },
  }),
);

vi.mock("next/navigation", () => ({ notFound: mockNotFound }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("../org-context", () => {
  class NoOrganizationError extends Error {}
  return { NoOrganizationError, getOrgContext: mockGetOrgContext };
});
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/server-registry.generated", () => ({ gatoConfig: {} }));
vi.mock("@/modules.data.generated", () => ({
  modules: [
    {
      key: "uploads",
      nav: [],
      routePrefixes: ["/files"],
      adminOnly: true,
      multiOrgRoles: ["owner"],
      permissions: {
        "uploads.delete-others": {
          defaultRoles: ["owner"],
          labelKey: "permission-delete-others",
        },
      },
    },
  ],
}));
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
import { DELETE_OTHERS } from "./member-role-fixture";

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

const OWNER_CONTEXT = {
  userId: "u1",
  organizationId: "org-1",
  orgRole: "owner",
  memberRole: "owner",
  userRole: "user",
  serviceMode: false,
  timezone: "UTC",
  impersonatedBy: null,
};

beforeEach(() => {
  mockEnv.MULTI_ORG = false;
  mockNotFound.mockClear();
  mockRedirect.mockClear();
  mockGetOrgContext.mockResolvedValue(OWNER_CONTEXT);
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("requirePermission on an adminOnly module open to owners with MULTI_ORG", () => {
  it("returns the owner's context with MULTI_ORG=true", async () => {
    mockEnv.MULTI_ORG = true;

    await expect(requirePermission(DELETE_OTHERS)).resolves.toEqual({
      userId: "u1",
      organizationId: "org-1",
      orgRole: "owner",
      memberRole: "owner",
      userRole: "user",
      serviceMode: false,
      timezone: "UTC",
      impersonatedBy: null,
    });
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it("calls notFound for the owner with MULTI_ORG=false", async () => {
    await expect(requirePermission(DELETE_OTHERS)).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(mockNotFound).toHaveBeenCalledTimes(1);
  });

  it("records the owner's denial with reason admin-only with MULTI_ORG=false", async () => {
    const records = captureRecords();

    await expect(requirePermission(DELETE_OTHERS)).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );

    expect(
      records.filter((record) => record.data.source === "requirePermission"),
    ).toEqual([
      {
        kind: "permission",
        data: {
          source: "requirePermission",
          key: "uploads.delete-others",
          userRole: "user",
          orgRole: "owner",
          memberRole: "owner",
          allowed: false,
          reason: "admin-only",
        },
      },
    ]);
  });
});

describe("checkPermission on an adminOnly module open to owners with MULTI_ORG", () => {
  it("returns the owner's context with MULTI_ORG=true", async () => {
    mockEnv.MULTI_ORG = true;

    await expect(checkPermission(DELETE_OTHERS)).resolves.toEqual({
      userId: "u1",
      organizationId: "org-1",
      orgRole: "owner",
      memberRole: "owner",
      userRole: "user",
      serviceMode: false,
      timezone: "UTC",
      impersonatedBy: null,
    });
  });

  it("returns null for the owner with MULTI_ORG=false", async () => {
    await expect(checkPermission(DELETE_OTHERS)).resolves.toBeNull();
    expect(mockNotFound).not.toHaveBeenCalled();
  });
});
