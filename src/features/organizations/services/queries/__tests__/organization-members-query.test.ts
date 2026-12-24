import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFindUniqueOrThrow, mockGetOrgContext } = vi.hoisted(() => ({
  mockFindUniqueOrThrow: vi.fn(),
  mockGetOrgContext: vi.fn(),
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    organization: {
      findUniqueOrThrow: (args: unknown) => mockFindUniqueOrThrow(args),
    },
  },
}));
vi.mock("@/shared/lib/auth/org-context", () => ({
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/modules.data.generated", async () => ({
  modules: (
    await import("@/test/fixtures/organization-roles")
  ).coreModulesUnder({}),
}));

import { getOrganizationMembersQuery } from "../organization-queries";

function organizationWith(user: Record<string, unknown>) {
  return {
    name: "Acme",
    members: [
      {
        id: "m1",
        role: "member",
        user: { id: "u1", name: "Jan", email: "jan@acme.pl", ...user },
      },
    ],
    invitations: [],
  };
}

function pendingInvitation(expiresAt: Date | null) {
  return {
    id: "inv-1",
    email: "bob@example.com",
    role: "member",
    status: "pending",
    expiresAt,
  };
}

describe("getOrganizationMembersQuery", () => {
  beforeEach(() => {
    mockFindUniqueOrThrow.mockReset();
    mockGetOrgContext.mockResolvedValue({
      userId: "owner-1",
      organizationId: "org-1",
      orgRole: "owner",
      memberRole: "owner",
      userRole: "user",
    });
  });

  it("selects banned and banExpires but never the reason", async () => {
    mockFindUniqueOrThrow.mockResolvedValue(
      organizationWith({ banned: false, banExpires: null }),
    );

    await getOrganizationMembersQuery();

    const args = mockFindUniqueOrThrow.mock.calls[0]?.[0];
    expect(args.where).toEqual({ id: "org-1" });
    expect(args.select.members.select.user).toEqual({
      select: {
        id: true,
        name: true,
        email: true,
        banned: true,
        banExpires: true,
      },
    });
  });

  it("indefinitely banned member is suspended and the row has exactly the old fields plus the flag and the roles the owner may assign", async () => {
    mockFindUniqueOrThrow.mockResolvedValue(
      organizationWith({ banned: true, banExpires: null }),
    );

    const { members } = await getOrganizationMembersQuery();

    expect(members).toEqual([
      {
        memberId: "m1",
        userId: "u1",
        name: "Jan",
        email: "jan@acme.pl",
        role: "member",
        suspended: true,
        assignableRoles: ["admin", "member"],
      },
    ]);
  });

  it("member banned until the future is suspended", async () => {
    mockFindUniqueOrThrow.mockResolvedValue(
      organizationWith({
        banned: true,
        banExpires: new Date("2999-01-01T00:00:00Z"),
      }),
    );

    const { members } = await getOrganizationMembersQuery();

    expect(members[0]?.suspended).toBe(true);
  });

  it("member whose ban expired is not suspended", async () => {
    mockFindUniqueOrThrow.mockResolvedValue(
      organizationWith({
        banned: true,
        banExpires: new Date("2020-01-01T00:00:00Z"),
      }),
    );

    const { members } = await getOrganizationMembersQuery();

    expect(members[0]?.suspended).toBe(false);
  });

  it("unbanned and null-banned members are not suspended", async () => {
    mockFindUniqueOrThrow.mockResolvedValue(
      organizationWith({ banned: false, banExpires: null }),
    );
    expect((await getOrganizationMembersQuery()).members[0]?.suspended).toBe(
      false,
    );

    mockFindUniqueOrThrow.mockResolvedValue(
      organizationWith({ banned: null, banExpires: null }),
    );
    expect((await getOrganizationMembersQuery()).members[0]?.suspended).toBe(
      false,
    );
  });

  it.each([
    ["2026-12-23T11:59:59.999Z", true],
    ["2026-12-23T12:00:00.000Z", true],
    ["2026-12-23T12:00:00.001Z", false],
  ])(
    "at 2026-12-23T12:00:00.000Z a pending invitation valid until %s is expired: %s",
    async (expiresAt, expired) => {
      vi.useFakeTimers({
        toFake: ["Date"],
        now: new Date("2026-12-23T12:00:00.000Z"),
      });
      mockFindUniqueOrThrow.mockResolvedValue({
        ...organizationWith({ banned: false, banExpires: null }),
        invitations: [pendingInvitation(new Date(expiresAt))],
      });

      const { invitations } = await getOrganizationMembersQuery().finally(() =>
        vi.useRealTimers(),
      );

      expect(invitations).toEqual([
        {
          id: "inv-1",
          email: "bob@example.com",
          role: "member",
          status: "pending",
          expiresAt,
          expired,
        },
      ]);
    },
  );

  it("a pending invitation without an expiry date is expired", async () => {
    mockFindUniqueOrThrow.mockResolvedValue({
      ...organizationWith({ banned: false, banExpires: null }),
      invitations: [pendingInvitation(null)],
    });

    const { invitations } = await getOrganizationMembersQuery();

    expect(invitations[0]).toMatchObject({ expiresAt: null, expired: true });
  });
});
