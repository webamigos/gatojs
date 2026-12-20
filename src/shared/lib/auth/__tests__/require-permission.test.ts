// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetSession,
  mockMemberFindFirst,
  mockOrganizationFindUnique,
  mockNotFound,
  mockRedirect,
  mockEnv,
  memberships,
} = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockMemberFindFirst: vi.fn(),
  mockOrganizationFindUnique: vi.fn(),
  mockNotFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  mockRedirect: vi.fn((args: unknown) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { args });
  }),
  mockEnv: { MULTI_ORG: false },
  memberships: [] as { organizationId: string; userId: string; role: string }[],
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ cookie: "session=abc" })),
}));
vi.mock("next/navigation", () => ({ notFound: mockNotFound }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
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

function bySource(records: Captured[], source: string): Captured[] {
  return records.filter((record) => record.data.source === source);
}

function signIn(
  activeOrganizationId: string | null,
  userRole = "user",
  userId = "u1",
): void {
  mockGetSession.mockResolvedValue({
    user: { id: userId, role: userRole },
    session: { activeOrganizationId },
  });
}

function asMember(role: string, userRole = "user"): void {
  memberships.push({ organizationId: "org-1", userId: "u1", role });
  signIn("org-1", userRole);
}

beforeEach(() => {
  memberships.length = 0;
  mockEnv.MULTI_ORG = false;
  mockGetSession.mockReset();
  mockOrganizationFindUnique.mockReset();
  mockOrganizationFindUnique.mockResolvedValue(null);
  mockMemberFindFirst.mockReset();
  mockMemberFindFirst.mockImplementation(
    async (args: { where: { organizationId?: string; userId?: string } }) => {
      const row = memberships.find(
        (membership) =>
          membership.organizationId === args.where.organizationId &&
          membership.userId === args.where.userId,
      );
      return row ? { role: row.role, organization: { timezone: null } } : null;
    },
  );
  mockNotFound.mockClear();
  mockRedirect.mockClear();
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("requirePermission", () => {
  it("returns the accountant's context for uploads.delete-others", async () => {
    asMember("accountant");

    await expect(requirePermission("uploads.delete-others")).resolves.toEqual({
      userId: "u1",
      organizationId: "org-1",
      orgRole: "member",
      memberRole: "accountant",
      userRole: "user",
      serviceMode: false,
      timezone: "UTC",
      impersonatedBy: null,
    });
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it("records the accountant's grant with source requirePermission and reason role-grant", async () => {
    asMember("accountant");
    const records = captureRecords();

    await requirePermission("uploads.delete-others");

    expect(bySource(records, "requirePermission")).toContainEqual({
      kind: "permission",
      data: {
        source: "requirePermission",
        key: "uploads.delete-others",
        userRole: "user",
        orgRole: "member",
        memberRole: "accountant",
        allowed: true,
        reason: "role-grant",
      },
    });
  });

  it("calls notFound for a plain member on uploads.delete-others", async () => {
    asMember("member");

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(mockNotFound).toHaveBeenCalledTimes(1);
  });

  it("records a plain member's denial with source requirePermission and nothing allowed", async () => {
    asMember("member");
    const records = captureRecords();

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );

    const entries = bySource(records, "requirePermission");
    expect(entries).toContainEqual({
      kind: "permission",
      data: {
        source: "requirePermission",
        key: "uploads.delete-others",
        userRole: "user",
        orgRole: "member",
        memberRole: "member",
        allowed: false,
        reason: "default-roles",
      },
    });
    expect(entries.filter((entry) => entry.data.allowed === true)).toEqual([]);
  });

  it("calls notFound for an org admin on uploads.delete-others, which F keeps for owners", async () => {
    asMember("admin");

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });

  it("calls notFound for an office-admin on uploads.delete-others", async () => {
    asMember("office-admin");

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });

  it("returns the files-admin's context for uploads.delete-others", async () => {
    asMember("files-admin");

    await expect(
      requirePermission("uploads.delete-others"),
    ).resolves.toMatchObject({ orgRole: "admin", memberRole: "files-admin" });
  });

  it("calls notFound for a stored role that F does not declare", async () => {
    asMember("gone");

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });

  it("returns the owner's context for uploads.delete-others", async () => {
    asMember("owner");

    await expect(
      requirePermission("uploads.delete-others"),
    ).resolves.toMatchObject({ orgRole: "owner", memberRole: "owner" });
  });

  it("calls notFound for an accountant on organizations.manage-settings, which the role does not grant", async () => {
    asMember("accountant");

    await expect(
      requirePermission("organizations.manage-settings"),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("returns the context of a global admin who is a plain member", async () => {
    asMember("member", "admin");

    await expect(
      requirePermission("uploads.delete-others"),
    ).resolves.toMatchObject({
      userId: "u1",
      userRole: "admin",
      orgRole: "member",
    });
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it("returns the service-mode context of a superadmin without a membership", async () => {
    signIn("org-1", "superadmin");
    mockOrganizationFindUnique.mockResolvedValue({ timezone: null });

    await expect(
      requirePermission("uploads.delete-others"),
    ).resolves.toMatchObject({
      userRole: "superadmin",
      orgRole: "owner",
      memberRole: "owner",
      serviceMode: true,
    });
  });

  it("redirects to /no-organization when the session has no active organization", async () => {
    signIn(null);

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/no-organization",
      locale: "en",
    });
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it("redirects to /no-organization when the user is not a member of the active organization", async () => {
    memberships.push({
      organizationId: "org-2",
      userId: "u1",
      role: "accountant",
    });
    signIn("org-1");

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/no-organization",
      locale: "en",
    });
  });

  it("redirects to /sign-in without a session and never calls notFound", async () => {
    mockGetSession.mockResolvedValue(null);

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/sign-in",
      locale: "en",
    });
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it("propagates a failing membership read instead of granting or hiding the page", async () => {
    signIn("org-1");
    mockMemberFindFirst.mockRejectedValue(new Error("db down"));

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "db down",
    );
    expect(mockNotFound).not.toHaveBeenCalled();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("decides with the role of the active organization when the user is accountant elsewhere", async () => {
    memberships.push(
      { organizationId: "org-a", userId: "u1", role: "accountant" },
      { organizationId: "org-b", userId: "u1", role: "member" },
    );
    signIn("org-b");

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );

    signIn("org-a");
    await expect(
      requirePermission("uploads.delete-others"),
    ).resolves.toMatchObject({
      organizationId: "org-a",
      memberRole: "accountant",
    });
  });

  it("gives the same answer on a second call", async () => {
    asMember("member");

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(mockNotFound).toHaveBeenCalledTimes(2);
  });

  it("a sink that flips the recorded decision cannot grant access", async () => {
    installDevtoolsSink(
      {
        record(_kind, data) {
          const mutable = data as Record<string, unknown>;
          mutable.allowed = true;
          mutable.userRole = "admin";
          mutable.memberRole = "accountant";
        },
      },
      () => undefined,
    );
    asMember("member");

    await expect(requirePermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });
});

describe("checkPermission", () => {
  it("returns null for a plain member on uploads.delete-others without calling notFound", async () => {
    asMember("member");

    await expect(checkPermission("uploads.delete-others")).resolves.toBeNull();
    expect(mockNotFound).not.toHaveBeenCalled();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("returns the accountant's context for uploads.delete-others", async () => {
    asMember("accountant");

    await expect(checkPermission("uploads.delete-others")).resolves.toEqual({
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

  it("records a plain member's denial with source checkPermission", async () => {
    asMember("member");
    const records = captureRecords();

    await checkPermission("uploads.delete-others");

    expect(bySource(records, "checkPermission")).toContainEqual({
      kind: "permission",
      data: {
        source: "checkPermission",
        key: "uploads.delete-others",
        userRole: "user",
        orgRole: "member",
        memberRole: "member",
        allowed: false,
        reason: "default-roles",
      },
    });
    expect(bySource(records, "requirePermission")).toEqual([]);
  });

  it("records the accountant's grant with source checkPermission and reason role-grant", async () => {
    asMember("accountant");
    const records = captureRecords();

    await checkPermission("uploads.delete-others");

    expect(bySource(records, "checkPermission")).toContainEqual({
      kind: "permission",
      data: {
        source: "checkPermission",
        key: "uploads.delete-others",
        userRole: "user",
        orgRole: "member",
        memberRole: "accountant",
        allowed: true,
        reason: "role-grant",
      },
    });
  });

  it("returns the context of a global admin", async () => {
    asMember("member", "superadmin");

    await expect(
      checkPermission("uploads.delete-others"),
    ).resolves.toMatchObject({ userRole: "superadmin" });
  });

  it("still redirects to /no-organization without an active organization", async () => {
    signIn(null);

    await expect(checkPermission("uploads.delete-others")).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/no-organization",
      locale: "en",
    });
  });

  it("propagates a failing membership read instead of returning null", async () => {
    signIn("org-1");
    mockMemberFindFirst.mockRejectedValue(new Error("db down"));

    await expect(checkPermission("uploads.delete-others")).rejects.toThrow(
      "db down",
    );
  });

  it("returns null in the organization where the user is a plain member and the context where they are accountant", async () => {
    memberships.push(
      { organizationId: "org-a", userId: "u1", role: "accountant" },
      { organizationId: "org-b", userId: "u1", role: "member" },
    );
    signIn("org-b");
    await expect(checkPermission("uploads.delete-others")).resolves.toBeNull();

    signIn("org-a");
    await expect(
      checkPermission("uploads.delete-others"),
    ).resolves.toMatchObject({ organizationId: "org-a" });
  });
});
