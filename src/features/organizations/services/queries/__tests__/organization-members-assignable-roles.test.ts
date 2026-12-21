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
vi.mock("@/gato.config", async () => ({
  default: (await import("@/test/fixtures/organization-roles"))
    .ROLES_OF_F_ON_CORE,
}));
vi.mock("@/modules.data.generated", async () => {
  const fixture = await import("@/test/fixtures/organization-roles");
  return { modules: fixture.coreModulesUnder(fixture.ROLES_OF_F_ON_CORE) };
});

import { getOrganizationMembersQuery } from "../organization-queries";

const EVERY_ROLE_BUT_OWNER = [
  "admin",
  "member",
  "accountant",
  "office-admin",
  "files-admin",
  "trusted-admin",
];

function memberRow(id: string, userId: string, role: string) {
  return {
    id,
    role,
    user: {
      id: userId,
      name: userId,
      email: `${userId}@acme.test`,
      banned: false,
      banExpires: null,
    },
  };
}

const ORGANIZATION = {
  name: "Acme",
  members: [
    memberRow("m-owner", "owner-1", "owner"),
    memberRow("m-admin", "admin-1", "admin"),
    memberRow("m-member", "member-1", "member"),
    memberRow("m-files", "files-1", "files-admin"),
    memberRow("m-accountant", "accountant-1", "accountant"),
    memberRow("m-office", "office-1", "office-admin"),
    memberRow("m-gone", "gone-1", "gone"),
  ],
  invitations: [],
};

function actor(userId: string, orgRole: string, memberRole: string) {
  return {
    userId,
    organizationId: "org-1",
    orgRole,
    memberRole,
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "UTC",
  };
}

async function rolesByMember() {
  const data = await getOrganizationMembersQuery();
  return {
    inviteRoles: data.inviteRoles,
    rows: Object.fromEntries(
      data.members.map((member) => [member.memberId, member.assignableRoles]),
    ),
  };
}

beforeEach(() => {
  mockFindUniqueOrThrow.mockResolvedValue(ORGANIZATION);
});

describe("getOrganizationMembersQuery role lists", () => {
  it("as owner lists every role but owner for invitations and for a member row", async () => {
    mockGetOrgContext.mockResolvedValue(actor("owner-1", "owner", "owner"));

    const { inviteRoles, rows } = await rolesByMember();

    expect(inviteRoles).toEqual([
      "admin",
      "member",
      "accountant",
      "office-admin",
      "files-admin",
      "trusted-admin",
    ]);
    expect(rows["m-member"]).toEqual([
      "admin",
      "member",
      "accountant",
      "office-admin",
      "files-admin",
      "trusted-admin",
    ]);
    expect(inviteRoles).not.toContain("owner");
    expect(rows["m-member"]).not.toContain("owner");
  });

  it("as owner never offers owner on any row and gives the own row an empty list", async () => {
    mockGetOrgContext.mockResolvedValue(actor("owner-1", "owner", "owner"));

    const { rows } = await rolesByMember();

    expect(rows["m-owner"]).toEqual([]);
    expect(rows["m-admin"]).toEqual(EVERY_ROLE_BUT_OWNER);
    expect(rows["m-files"]).toEqual(EVERY_ROLE_BUT_OWNER);
    expect(Object.values(rows).flat()).not.toContain("owner");
  });

  it("as admin offers admin, member and office admin for invitations", async () => {
    mockGetOrgContext.mockResolvedValue(actor("admin-1", "admin", "admin"));

    const { inviteRoles } = await rolesByMember();

    expect(inviteRoles).toEqual(["admin", "member", "office-admin"]);
  });

  it("as admin gives rows the admin can change the admin's list and every other row an empty list", async () => {
    mockGetOrgContext.mockResolvedValue(actor("admin-1", "admin", "admin"));

    const { rows } = await rolesByMember();

    expect(rows).toEqual({
      "m-owner": [],
      "m-admin": [],
      "m-member": ["admin", "member", "office-admin"],
      "m-files": [],
      "m-accountant": [],
      "m-office": ["admin", "member", "office-admin"],
      "m-gone": ["admin", "member", "office-admin"],
    });
  });

  it("as files admin decides by the member role, not by the admin base", async () => {
    mockGetOrgContext.mockResolvedValue(
      actor("files-1", "admin", "files-admin"),
    );

    const { inviteRoles, rows } = await rolesByMember();

    expect(inviteRoles).toEqual([
      "admin",
      "member",
      "accountant",
      "office-admin",
      "files-admin",
    ]);
    expect(rows["m-files"]).toEqual([]);
    expect(rows["m-accountant"]).toEqual([
      "admin",
      "member",
      "accountant",
      "office-admin",
      "files-admin",
    ]);
  });

  it.each([
    ["member", "member-1", "member"],
    ["accountant", "accountant-1", "accountant"],
  ])(
    "as %s offers nothing to invite and nothing on any row",
    async (_label, userId, memberRole) => {
      mockGetOrgContext.mockResolvedValue(actor(userId, "member", memberRole));

      const { inviteRoles, rows } = await rolesByMember();

      expect(inviteRoles).toEqual([]);
      expect(Object.values(rows).flat()).toEqual([]);
    },
  );

  it("rejects without reading members when there is no organization context", async () => {
    mockGetOrgContext.mockRejectedValue(new Error("no organization"));

    await expect(getOrganizationMembersQuery()).rejects.toThrow(
      "no organization",
    );
    expect(mockFindUniqueOrThrow).not.toHaveBeenCalled();
  });

  it("rejects when the database read fails", async () => {
    mockGetOrgContext.mockResolvedValue(actor("owner-1", "owner", "owner"));
    mockFindUniqueOrThrow.mockRejectedValue(new Error("database down"));

    await expect(getOrganizationMembersQuery()).rejects.toThrow(
      "database down",
    );
  });

  it("reads only the active organization", async () => {
    mockGetOrgContext.mockResolvedValue(actor("owner-1", "owner", "owner"));

    await getOrganizationMembersQuery();

    expect(mockFindUniqueOrThrow.mock.calls[0]?.[0]).toMatchObject({
      where: { id: "org-1" },
    });
  });
});
