import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockGetImpersonatedByUserId } = vi.hoisted(() => ({
  mockPrisma: { user: { findUnique: vi.fn() } },
  mockGetImpersonatedByUserId: vi.fn(),
}));

vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getImpersonatedByUserId: () => mockGetImpersonatedByUserId(),
}));

import { resolveAccountAction } from "../resolve-account-action";

const ADMIN_CONTEXT = {
  userId: "a1",
  organizationId: "org-1",
  orgRole: "admin",
  memberRole: "admin",
  userRole: "admin",
  serviceMode: false,
  timezone: "Europe/Warsaw",
  impersonatedBy: null,
} as const;

const SUPERADMIN_CONTEXT = {
  userId: "s1",
  organizationId: "org-1",
  orgRole: "owner",
  memberRole: "owner",
  userRole: "superadmin",
  serviceMode: true,
  timezone: "Europe/Warsaw",
  impersonatedBy: null,
} as const;

const MEMBER_CONTEXT = {
  userId: "m1",
  organizationId: "org-1",
  orgRole: "member",
  memberRole: "member",
  userRole: "user",
  serviceMode: false,
  timezone: "Europe/Warsaw",
  impersonatedBy: null,
} as const;

const TARGET_ROW = {
  id: "u1",
  email: "u1@example.com",
  role: "user",
  banned: false,
  banExpires: null,
};

beforeEach(() => {
  mockGetImpersonatedByUserId.mockResolvedValue(null);
  mockPrisma.user.findUnique.mockResolvedValue(TARGET_ROW);
});

describe("resolveAccountAction: refusals in order", () => {
  it("refuses an impersonation session first, without reading the target", async () => {
    const result = await resolveAccountAction({
      userId: "u1",
      context: { ...SUPERADMIN_CONTEXT, impersonatedBy: "u-super" },
    });

    expect(result).toEqual({ ok: false, code: "users.impersonating" });
    expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("reports impersonation before a missing admin role", async () => {
    const result = await resolveAccountAction({
      userId: "u1",
      context: { ...MEMBER_CONTEXT, impersonatedBy: "u-super" },
    });

    expect(result).toEqual({ ok: false, code: "users.impersonating" });
  });

  it("refuses an admin target context carrying impersonatedBy u-super", async () => {
    const result = await resolveAccountAction({
      userId: "u1",
      context: { ...ADMIN_CONTEXT, impersonatedBy: "u-super" },
    });

    expect(result).toEqual({ ok: false, code: "users.impersonating" });
    expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("trusts the context, not the cookie-cached session helper", async () => {
    mockGetImpersonatedByUserId.mockResolvedValue("u-super");

    const result = await resolveAccountAction({
      userId: "u1",
      context: ADMIN_CONTEXT,
    });

    expect(result).toMatchObject({ ok: true, target: { id: "u1" } });
  });

  it("refuses a context without a global admin role before reading the target", async () => {
    const result = await resolveAccountAction({
      userId: "u1",
      context: MEMBER_CONTEXT,
    });

    expect(result).toEqual({ ok: false, code: "core.denied" });
    expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("refuses an organization owner who is not a global admin", async () => {
    const result = await resolveAccountAction({
      userId: "u1",
      context: { ...MEMBER_CONTEXT, userId: "o1", orgRole: "owner" },
    });

    expect(result).toEqual({ ok: false, code: "core.denied" });
    expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("reports an unknown target before the self check", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);

    const result = await resolveAccountAction({
      userId: "a1",
      context: ADMIN_CONTEXT,
    });

    expect(result).toEqual({ ok: false, code: "users.user-not-found" });
  });

  it("refuses the actor's own account", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...TARGET_ROW,
      id: "a1",
      role: "admin",
    });

    const result = await resolveAccountAction({
      userId: "a1",
      context: ADMIN_CONTEXT,
    });

    expect(result).toEqual({ ok: false, code: "users.self" });
  });

  it("refuses a superadmin acting on their own account", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...TARGET_ROW,
      id: "s1",
      role: "superadmin",
    });

    const result = await resolveAccountAction({
      userId: "s1",
      context: SUPERADMIN_CONTEXT,
    });

    expect(result).toEqual({ ok: false, code: "users.self" });
  });

  it("refuses an admin acting on a superadmin", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...TARGET_ROW,
      id: "s2",
      role: "superadmin",
    });

    const result = await resolveAccountAction({
      userId: "s2",
      context: ADMIN_CONTEXT,
    });

    expect(result).toEqual({ ok: false, code: "users.superadmin-target" });
  });

  it("treats a stored multi-valued role containing superadmin as a superadmin target", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...TARGET_ROW,
      id: "mixed-1",
      role: "user,superadmin",
    });

    const result = await resolveAccountAction({
      userId: "mixed-1",
      context: ADMIN_CONTEXT,
    });

    expect(result).toEqual({ ok: false, code: "users.superadmin-target" });
  });
});

describe("resolveAccountAction: allowed", () => {
  it("looks the target up by the requested id and returns the account", async () => {
    const result = await resolveAccountAction({
      userId: "u1",
      context: ADMIN_CONTEXT,
    });

    expect(mockPrisma.user.findUnique).toHaveBeenCalledTimes(1);
    expect(mockPrisma.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "u1" } }),
    );
    expect(result).toEqual({
      ok: true,
      target: {
        id: "u1",
        email: "u1@example.com",
        role: "user",
        banned: false,
        banExpires: null,
      },
    });
  });

  it("returns a suspended target with its expiry", async () => {
    const banExpires = new Date("2026-12-11T10:00:00.000Z");
    mockPrisma.user.findUnique.mockResolvedValue({
      ...TARGET_ROW,
      banned: true,
      banExpires,
    });

    const result = await resolveAccountAction({
      userId: "u1",
      context: ADMIN_CONTEXT,
    });

    expect(result).toEqual({
      ok: true,
      target: {
        id: "u1",
        email: "u1@example.com",
        role: "user",
        banned: true,
        banExpires: new Date("2026-12-11T10:00:00.000Z"),
      },
    });
  });

  it("lets an admin act on another admin", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...TARGET_ROW,
      id: "a2",
      role: "admin",
    });

    const result = await resolveAccountAction({
      userId: "a2",
      context: ADMIN_CONTEXT,
    });

    expect(result).toMatchObject({
      ok: true,
      target: { id: "a2", role: "admin" },
    });
  });

  it("lets a superadmin act on another superadmin", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...TARGET_ROW,
      id: "s2",
      role: "superadmin",
    });

    const result = await resolveAccountAction({
      userId: "s2",
      context: SUPERADMIN_CONTEXT,
    });

    expect(result).toMatchObject({
      ok: true,
      target: { id: "s2", role: "superadmin" },
    });
  });

  it("lets a superadmin act on an admin", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...TARGET_ROW,
      id: "a2",
      role: "admin",
    });

    const result = await resolveAccountAction({
      userId: "a2",
      context: SUPERADMIN_CONTEXT,
    });

    expect(result).toMatchObject({ ok: true, target: { id: "a2" } });
  });
});
