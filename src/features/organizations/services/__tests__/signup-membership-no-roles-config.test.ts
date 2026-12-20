import { testId } from "@/test/ids";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    organization: { findFirst: vi.fn(), create: vi.fn() },
    invitation: { findFirst: vi.fn(), update: vi.fn() },
    member: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));

import { resolveSignupMembership } from "../signup-membership";

function resolveInvitedWithRole(role: string) {
  mockPrisma.invitation.findFirst.mockResolvedValue({
    id: testId("inv-1"),
    organizationId: "org-invited",
    role,
  });
  return resolveSignupMembership({
    multiOrg: true,
    invitationId: testId("inv-1"),
    userName: "Ala",
    email: "ala@example.com",
  });
}

describe("resolveSignupMembership without organization roles in the config", () => {
  beforeEach(() => {
    mockPrisma.invitation.findFirst.mockResolvedValue(null);
  });

  it("keeps the invitation role admin", async () => {
    expect(await resolveInvitedWithRole("admin")).toEqual({
      action: "join",
      organizationId: "org-invited",
      role: "admin",
      invitationId: testId("inv-1"),
    });
  });

  it("joins as member when the invitation role is accountant, which no config declares", async () => {
    expect(await resolveInvitedWithRole("accountant")).toMatchObject({
      action: "join",
      role: "member",
    });
  });
});
