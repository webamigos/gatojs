import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetOrgContext } = vi.hoisted(() => ({
  mockGetOrgContext: vi.fn(),
}));

vi.mock("@/shared/lib/auth/org-context", () => ({
  getOrgContext: () => mockGetOrgContext(),
}));

import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { getOrganizationMembersQuery } from "../organization-queries";

describe("getOrganizationMembersQuery (two organizations)", () => {
  let owner: { id: string };
  let org1: { id: string };

  beforeEach(async () => {
    await resetDatabase();
    owner = await createUser({ email: "owner@one.pl" });
    const suspended = await createUser({ email: "spammer@one.pl" });
    const other = await createUser({ email: "other@two.pl" });
    await prisma.user.update({
      where: { id: suspended.id },
      data: { banned: true, banReason: "spam", banExpires: null },
    });
    await prisma.user.update({
      where: { id: other.id },
      data: {
        banned: true,
        banReason: "elsewhere",
        banExpires: new Date("2999-01-01T00:00:00Z"),
      },
    });
    org1 = await createOrganization({
      name: "Org One",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      members: [
        { userId: owner.id, role: "owner" },
        { userId: suspended.id, role: "member" },
      ],
    });
    await createOrganization({
      name: "Org Two",
      createdAt: new Date("2026-01-02T00:00:00Z"),
      members: [{ userId: other.id, role: "member" }],
    });
    mockGetOrgContext.mockResolvedValue({
      userId: owner.id,
      organizationId: org1.id,
      orgRole: "owner",
    });
  });

  it("flags a suspended member without leaking the reason or the date", async () => {
    const result = await getOrganizationMembersQuery();

    const byEmail = Object.fromEntries(
      result.members.map((member) => [member.email, member.suspended]),
    );
    expect(byEmail).toEqual({
      "owner@one.pl": false,
      "spammer@one.pl": true,
    });
    const json = JSON.stringify(result);
    expect(json).not.toContain('spam"');
    expect(json).not.toContain("elsewhere");
    expect(json).not.toContain("2999");
    expect(json).not.toContain("banReason");
    expect(json).not.toContain("banExpires");
  });

  it("does not list a suspended user who belongs only to another organization", async () => {
    const result = await getOrganizationMembersQuery();

    expect(result.members.map((member) => member.email).sort()).toEqual([
      "owner@one.pl",
      "spammer@one.pl",
    ]);
  });
});
