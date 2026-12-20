import { testId } from "@/test/ids";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, F } = vi.hoisted(() => ({
  mockPrisma: {
    organization: { findFirst: vi.fn(), create: vi.fn() },
    invitation: { findFirst: vi.fn(), update: vi.fn() },
    member: { create: vi.fn() },
    $transaction: vi.fn(),
  },
  F: {
    modules: {
      uploads: { permissions: { "uploads.delete-others": ["owner"] } },
    },
    organizationRoles: {
      accountant: {
        base: "member",
        label: { en: "Accountant", pl: "Księgowy" },
        permissions: ["uploads.delete-others"],
      },
      "office-admin": {
        base: "admin",
        label: { en: "Office admin", pl: "Administrator biura" },
        permissions: [],
      },
      "files-admin": {
        base: "admin",
        label: { en: "Files admin", pl: "Administrator plików" },
        permissions: ["uploads.delete-others"],
      },
      "trusted-admin": {
        base: "admin",
        label: { en: "Trusted admin", pl: "Zaufany administrator" },
        permissions: [],
        ownerOnly: true,
      },
    },
  },
}));

vi.mock("@/gato.config", () => ({ default: F }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));

import {
  applySignupMembership,
  resolveSignupMembership,
} from "../signup-membership";

function invitationWithRole(role: string) {
  mockPrisma.invitation.findFirst.mockResolvedValue({
    id: testId("inv-1"),
    organizationId: "org-invited",
    role,
  });
}

function resolveInvited() {
  return resolveSignupMembership({
    multiOrg: false,
    invitationId: testId("inv-1"),
    userName: "Ala",
    email: "ala@example.com",
  });
}

describe("resolveSignupMembership with custom organization roles", () => {
  beforeEach(() => {
    mockPrisma.invitation.findFirst.mockResolvedValue(null);
    mockPrisma.organization.findFirst.mockResolvedValue(null);
  });

  it("keeps the declared custom role accountant from the invitation", async () => {
    invitationWithRole("accountant");

    expect(await resolveInvited()).toEqual({
      action: "join",
      organizationId: "org-invited",
      role: "accountant",
      invitationId: testId("inv-1"),
    });
  });

  it.each(["office-admin", "files-admin", "trusted-admin"])(
    "keeps the declared custom role %s from the invitation",
    async (role) => {
      invitationWithRole(role);

      expect(await resolveInvited()).toMatchObject({ action: "join", role });
    },
  );

  it.each(["owner", "admin", "member"])(
    "keeps the built-in role %s from the invitation",
    async (role) => {
      invitationWithRole(role);

      expect(await resolveInvited()).toMatchObject({ action: "join", role });
    },
  );

  it("joins as member when the invitation role gone is not declared", async () => {
    invitationWithRole("gone");

    expect(await resolveInvited()).toEqual({
      action: "join",
      organizationId: "org-invited",
      role: "member",
      invitationId: testId("inv-1"),
    });
  });

  it.each(["", "admin,member", "Accountant", "superadmin", "accountant "])(
    "joins as member when the invitation role %j is not a declared role",
    async (role) => {
      invitationWithRole(role);

      expect(await resolveInvited()).toMatchObject({
        action: "join",
        role: "member",
      });
    },
  );
});

describe("applySignupMembership with a custom organization role", () => {
  beforeEach(() => {
    mockPrisma.$transaction.mockImplementation(async (ops: unknown[]) => ops);
    mockPrisma.member.create.mockImplementation((args: unknown) => ({
      id: "mem-joined",
      args,
    }));
    mockPrisma.invitation.update.mockImplementation((args: unknown) => ({
      id: testId("inv-1"),
      args,
    }));
  });

  it("writes the member row with the custom role accountant", async () => {
    await applySignupMembership("user-1", {
      action: "join",
      organizationId: "org-invited",
      role: "accountant",
      invitationId: testId("inv-1"),
    });

    expect(mockPrisma.member.create).toHaveBeenCalledWith({
      data: {
        organizationId: "org-invited",
        userId: "user-1",
        role: "accountant",
      },
    });
  });
});
