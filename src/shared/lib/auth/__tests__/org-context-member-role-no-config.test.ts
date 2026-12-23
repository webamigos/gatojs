// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession, mockMemberFindFirst, mockLogger } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockMemberFindFirst: vi.fn(),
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
    organization: { findUnique: vi.fn(async () => ({ timezone: null })) },
  },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/server-registry.generated", () => ({ gatoConfig: {} }));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("./member-role-fixture")).fixtureModules,
}));
vi.mock("@/modules.client.generated", async () => ({
  authClientPlugins: [],
  gatoBranding: {},
  clientModules: (await import("./member-role-fixture")).fixtureModules,
}));

import { getOrgContext } from "../org-context";

function signedInMember(role: string): void {
  mockGetSession.mockResolvedValue({
    user: { id: "u1", role: "user" },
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
  mockLogger.warn.mockReset();
});

describe("getOrgContext without organizationRoles in the config", () => {
  it("returns orgRole admin and memberRole admin for an admin row", async () => {
    signedInMember("admin");

    await expect(getOrgContext()).resolves.toEqual({
      userId: "u1",
      organizationId: "org-1",
      orgRole: "admin",
      memberRole: "admin",
      userRole: "user",
      serviceMode: false,
      timezone: "UTC",
      impersonatedBy: null,
    });
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("treats accountant as an undeclared role acting as member", async () => {
    signedInMember("accountant");

    await expect(getOrgContext()).resolves.toMatchObject({
      orgRole: "member",
      memberRole: "accountant",
    });
    expect(mockLogger.warn).toHaveBeenCalledWith(
      "[AUTH] Organization role is not declared; acting as member",
      { code: "ORGANIZATION_ROLE_UNKNOWN", role: "accountant" },
    );
  });
});
