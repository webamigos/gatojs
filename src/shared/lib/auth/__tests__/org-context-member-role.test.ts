// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetSession,
  mockMemberFindFirst,
  mockOrganizationFindUnique,
  mockLogger,
} = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockMemberFindFirst: vi.fn(),
  mockOrganizationFindUnique: vi.fn(),
  mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ cookie: "session=abc" })),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: mockMemberFindFirst },
    organization: { findUnique: mockOrganizationFindUnique },
  },
}));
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
import { getOrgContext, NoOrganizationError } from "../org-context";
import { can } from "../permissions";

const UNKNOWN_ROLE_WARNING =
  "[AUTH] Organization role is not declared; acting as member";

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

function signedInMember(role: string, userRole = "user"): void {
  mockGetSession.mockResolvedValue({
    user: { id: "u1", role: userRole },
    session: { activeOrganizationId: "org-1" },
  });
  mockMemberFindFirst.mockResolvedValue({
    role,
    organization: { timezone: null },
  });
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockMemberFindFirst.mockReset();
  mockOrganizationFindUnique.mockReset();
  mockOrganizationFindUnique.mockResolvedValue({ timezone: null });
  mockLogger.warn.mockReset();
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("getOrgContext with a custom role built on member", () => {
  it("returns orgRole member and memberRole accountant", async () => {
    signedInMember("accountant");

    await expect(getOrgContext()).resolves.toEqual({
      userId: "u1",
      organizationId: "org-1",
      orgRole: "member",
      memberRole: "accountant",
      userRole: "user",
      serviceMode: false,
      timezone: "UTC",
      impersonatedBy: null,
    });
  });

  it("logs no warning for a declared custom role", async () => {
    signedInMember("accountant");

    await getOrgContext();

    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("records the member role as known in the dev console context entry", async () => {
    signedInMember("accountant");
    const records = captureRecords();

    await getOrgContext();

    expect(records).toEqual([
      {
        kind: "context",
        data: {
          outcome: "ok",
          userId: "u1",
          organizationId: "org-1",
          orgRole: "member",
          memberRole: "accountant",
          roleKnown: true,
          userRole: "user",
          serviceMode: false,
        },
      },
    ]);
  });

  it("gives the accountant context uploads.delete-others through can", async () => {
    signedInMember("accountant");

    const context = await getOrgContext();

    expect(can(context, "uploads.delete-others")).toBe(true);
  });

  it("still reads the membership of the active organization only", async () => {
    signedInMember("accountant");

    await getOrgContext();

    expect(mockMemberFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: "org-1", userId: "u1" },
      }),
    );
  });
});

describe("getOrgContext with a custom role built on admin", () => {
  it("returns orgRole admin and memberRole files-admin", async () => {
    signedInMember("files-admin");

    await expect(getOrgContext()).resolves.toMatchObject({
      orgRole: "admin",
      memberRole: "files-admin",
      serviceMode: false,
    });
  });

  it("returns orgRole admin and memberRole trusted-admin", async () => {
    signedInMember("trusted-admin");

    await expect(getOrgContext()).resolves.toMatchObject({
      orgRole: "admin",
      memberRole: "trusted-admin",
    });
  });
});

describe("getOrgContext with built-in roles under a config with custom roles", () => {
  it.each(["owner", "admin", "member"] as const)(
    "returns orgRole and memberRole %s for a row with that built-in role",
    async (role) => {
      signedInMember(role);

      await expect(getOrgContext()).resolves.toMatchObject({
        orgRole: role,
        memberRole: role,
      });
      expect(mockLogger.warn).not.toHaveBeenCalled();
    },
  );
});

describe("getOrgContext with an undeclared stored role", () => {
  it("acts as member, warns once per name and records the role as unknown", async () => {
    signedInMember("gone");
    const records = captureRecords();

    const first = await getOrgContext();
    const second = await getOrgContext();

    expect(mockMemberFindFirst).toHaveBeenCalledTimes(2);
    expect(first).toMatchObject({ orgRole: "member", memberRole: "gone" });
    expect(second).toMatchObject({ orgRole: "member", memberRole: "gone" });
    expect(mockLogger.warn).toHaveBeenCalledTimes(1);
    expect(mockLogger.warn).toHaveBeenCalledWith(UNKNOWN_ROLE_WARNING, {
      code: "ORGANIZATION_ROLE_UNKNOWN",
      role: "gone",
    });
    expect(records[0]).toEqual({
      kind: "context",
      data: {
        outcome: "ok",
        userId: "u1",
        organizationId: "org-1",
        orgRole: "member",
        memberRole: "gone",
        roleKnown: false,
        userRole: "user",
        serviceMode: false,
      },
    });
  });

  it("warns again for another undeclared name", async () => {
    signedInMember("retired");

    await getOrgContext();

    expect(mockLogger.warn).toHaveBeenCalledTimes(1);
    expect(mockLogger.warn).toHaveBeenCalledWith(UNKNOWN_ROLE_WARNING, {
      code: "ORGANIZATION_ROLE_UNKNOWN",
      role: "retired",
    });
  });

  it("acts as member for the comma list admin,member", async () => {
    signedInMember("admin,member");

    await expect(getOrgContext()).resolves.toMatchObject({
      orgRole: "member",
      memberRole: "admin,member",
    });
  });

  it.each(["owner-old", "Admin", "files-admin ", "office-admin,admin"])(
    "acts as member for the undeclared name %j that resembles another role",
    async (role) => {
      signedInMember(role);

      await expect(getOrgContext()).resolves.toMatchObject({
        orgRole: "member",
        memberRole: role,
      });
    },
  );

  it("keeps the member default roles and no custom grant for an undeclared role", async () => {
    signedInMember("vanished");

    const context = await getOrgContext();

    expect(can(context, "reports.view")).toBe(true);
    expect(can(context, "uploads.delete-others")).toBe(false);
    expect(can(context, "organizations.manage-settings")).toBe(false);
  });
});

describe("getOrgContext of a superadmin in service mode", () => {
  it("returns orgRole owner, memberRole owner and serviceMode true", async () => {
    mockGetSession.mockResolvedValue({
      user: { id: "sa-1", role: "superadmin" },
      session: { activeOrganizationId: "org-2" },
    });
    mockMemberFindFirst.mockResolvedValue(null);
    mockOrganizationFindUnique.mockResolvedValue({ timezone: null });
    const records = captureRecords();

    await expect(getOrgContext()).resolves.toEqual({
      userId: "sa-1",
      organizationId: "org-2",
      orgRole: "owner",
      memberRole: "owner",
      userRole: "superadmin",
      serviceMode: true,
      timezone: "UTC",
      impersonatedBy: null,
    });
    expect(records[0]?.data).toMatchObject({
      memberRole: "owner",
      roleKnown: true,
      serviceMode: true,
    });
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("uses the membership role of a superadmin who is an accountant member", async () => {
    signedInMember("accountant", "superadmin");

    await expect(getOrgContext()).resolves.toMatchObject({
      orgRole: "member",
      memberRole: "accountant",
      serviceMode: false,
    });
  });
});

describe("getOrgContext without a membership", () => {
  it("records memberRole null and throws NoOrganizationError", async () => {
    mockGetSession.mockResolvedValue({
      user: { id: "u1", role: "user" },
      session: { activeOrganizationId: "org-1" },
    });
    mockMemberFindFirst.mockResolvedValue(null);
    const records = captureRecords();

    await expect(getOrgContext()).rejects.toBeInstanceOf(NoOrganizationError);
    expect(records[0]?.data).toMatchObject({
      outcome: "no-organization",
      memberRole: null,
      roleKnown: false,
    });
  });
});
