import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { database, mockGetOrgContext } = vi.hoisted(() => ({
  database: {
    organization: { findUniqueOrThrow: vi.fn() },
    invitation: { findMany: vi.fn() },
    member: { findMany: vi.fn(), count: vi.fn() },
  },
  mockGetOrgContext: vi.fn(),
}));

vi.mock("@/shared/lib/prisma", () => ({ prisma: database }));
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

import { captureLogs, type LogCapture } from "@/test/logs";
import { listOrganizationMembersQuery } from "../organization-queries";

const NOW = new Date("2026-06-15T12:00:00.000Z");
const MUCH_LATER = new Date("2099-01-01T00:00:00.000Z");

const EVERY_ORDER = [
  ["the default order", {}],
  ["the status order", { sortBy: "status" }],
  ["the reversed status order", { sortBy: "status", sortDir: "desc" }],
] as const;

const EVERY_ROLE_BUT_OWNER = [
  "admin",
  "member",
  "accountant",
  "office-admin",
  "files-admin",
  "trusted-admin",
];

function memberRow(
  id: string,
  userId: string,
  role: string,
  user: Record<string, unknown> = {},
) {
  return {
    id,
    role,
    createdAt: new Date("2026-02-03T04:05:06.000Z"),
    user: {
      id: userId,
      name: userId,
      email: `${userId}@acme.test`,
      banned: false,
      banExpires: null,
      ...user,
    },
  };
}

const MEMBERS = [
  memberRow("m-owner", "owner-1", "owner"),
  memberRow("m-admin", "admin-1", "admin"),
  memberRow("m-member", "member-1", "member"),
  memberRow("m-files", "files-1", "files-admin"),
  memberRow("m-accountant", "accountant-1", "accountant"),
  memberRow("m-office", "office-1", "office-admin"),
  memberRow("m-gone", "gone-1", "gone"),
];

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

function pendingInvitation(expiresAt: Date | null) {
  return {
    id: "inv-1",
    email: "bob@example.com",
    role: "member",
    status: "pending",
    expiresAt,
  };
}

function foundMembers(rows: ReturnType<typeof memberRow>[]): void {
  database.member.findMany.mockResolvedValue(rows);
  database.member.count.mockResolvedValue(rows.length);
}

function expectNoDatabaseRead(): void {
  expect(database.organization.findUniqueOrThrow).not.toHaveBeenCalled();
  expect(database.invitation.findMany).not.toHaveBeenCalled();
  expect(database.member.findMany).not.toHaveBeenCalled();
  expect(database.member.count).not.toHaveBeenCalled();
}

function memberConditions(): Record<string, unknown>[] {
  return [
    ...database.member.count.mock.calls,
    ...database.member.findMany.mock.calls,
  ].map(([args]) => args.where);
}

async function rolesByMember() {
  const data = await listOrganizationMembersQuery({});
  return {
    inviteRoles: data.inviteRoles,
    rows: Object.fromEntries(
      data.members.items.map((member) => [
        member.memberId,
        member.assignableRoles,
      ]),
    ),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  database.organization.findUniqueOrThrow.mockResolvedValue({ name: "Acme" });
  database.invitation.findMany.mockResolvedValue([]);
  foundMembers([]);
  mockGetOrgContext.mockResolvedValue(actor("owner-1", "owner", "owner"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each(EVERY_ORDER)(
  "listOrganizationMembersQuery in %s",
  (_name, input) => {
    it.each([
      ["without a session", "NEXT_REDIRECT"],
      ["without an active organization", "NO_ORGANIZATION"],
    ])("refuses a visitor %s before any read", async (_visitor, refusal) => {
      mockGetOrgContext.mockRejectedValue(new Error(refusal));

      await expect(listOrganizationMembersQuery(input)).rejects.toThrow(
        refusal,
      );
      expectNoDatabaseRead();
    });

    it("counts and reads only members of the active organization, whatever the input says", async () => {
      foundMembers([memberRow("m-member", "member-1", "member")]);

      await listOrganizationMembersQuery({
        ...input,
        search: "jan",
        status: "suspended",
        organizationId: "org-2",
      });

      const conditions = memberConditions();
      expect(conditions.length).toBeGreaterThanOrEqual(2);
      for (const where of conditions) {
        expect(where).toHaveProperty("organizationId", "org-1");
        expect(where).not.toHaveProperty("OR");
      }
      expect(inspect(conditions, { depth: null })).not.toContain("org-2");
    });

    it("judges every suspension at the moment the list was asked for", async () => {
      const banEndsInAnHour = {
        banned: true,
        banExpires: new Date("2026-06-15T13:00:00.000Z"),
      };
      database.member.count.mockImplementation(async () => {
        vi.setSystemTime(MUCH_LATER);
        return 1;
      });
      database.member.findMany.mockImplementation(async () => {
        vi.setSystemTime(MUCH_LATER);
        return [memberRow("m-1", "ann", "member", banEndsInAnHour)];
      });

      const { members } = await listOrganizationMembersQuery({
        ...input,
        status: "suspended",
      });

      expect(members.items[0]?.suspended).toBe(true);
      const conditions = inspect(memberConditions(), { depth: null });
      expect(conditions).toContain("2026-06-15T12:00:00.000Z");
      expect(conditions).not.toContain("2099-01-01");
    });

    it.each([
      ["the organization", database.organization.findUniqueOrThrow],
      ["the invitations", database.invitation.findMany],
      ["the number of members", database.member.count],
      ["the members", database.member.findMany],
    ])("fails when %s cannot be read", async (_part, read) => {
      foundMembers([memberRow("m-member", "member-1", "member")]);
      read.mockRejectedValue(new Error("DATABASE_DOWN"));

      await expect(listOrganizationMembersQuery(input)).rejects.toThrow(
        "DATABASE_DOWN",
      );
    });
  },
);

describe("listOrganizationMembersQuery", () => {
  it("gives the organization, the caller and an empty page when nobody is found", async () => {
    await expect(listOrganizationMembersQuery({})).resolves.toEqual({
      organizationName: "Acme",
      currentUserId: "owner-1",
      currentRole: "owner",
      members: {
        items: [],
        totalItems: 0,
        totalPages: 0,
        currentPage: 1,
        pageSize: 50,
      },
      invitations: [],
      inviteRoles: [
        "admin",
        "member",
        "accountant",
        "office-admin",
        "files-admin",
        "trusted-admin",
      ],
    });
  });

  it("gives a suspended member the flag and the join date, and nothing about the ban", async () => {
    foundMembers([
      memberRow("m-1", "ann", "member", {
        banned: true,
        banReason: "spam",
        banExpires: new Date("2026-06-16T12:00:00.000Z"),
      }),
    ]);

    const { members } = await listOrganizationMembersQuery({});

    expect(members.items).toEqual([
      {
        memberId: "m-1",
        userId: "ann",
        name: "ann",
        email: "ann@acme.test",
        role: "member",
        suspended: true,
        assignableRoles: [
          "admin",
          "member",
          "accountant",
          "office-admin",
          "files-admin",
          "trusted-admin",
        ],
        joinedAt: "2026-02-03T04:05:06.000Z",
      },
    ]);
  });

  it("asks for the suspension of a member and never for the reason", async () => {
    await listOrganizationMembersQuery({});

    expect(
      database.member.findMany.mock.calls[0]?.[0].select.user.select,
    ).toEqual({
      id: true,
      name: true,
      email: true,
      banned: true,
      banExpires: true,
    });
  });

  it.each([
    ["banned without an end", true, null, true],
    ["banned until later", true, new Date("2999-01-01T00:00:00.000Z"), true],
    ["whose ban is over", true, new Date("2020-01-01T00:00:00.000Z"), false],
    ["not banned", false, null, false],
    ["with no ban information", null, null, false],
  ])(
    "a member %s has the right suspended flag",
    async (_label, banned, banExpires, suspended) => {
      foundMembers([memberRow("m-1", "ann", "member", { banned, banExpires })]);

      const { members } = await listOrganizationMembersQuery({});

      expect(members.items[0]?.suspended).toBe(suspended);
    },
  );

  it("names the organization of the context and asks only for its pending invitations", async () => {
    await listOrganizationMembersQuery({ organizationId: "org-2" });

    expect(
      database.organization.findUniqueOrThrow.mock.calls[0]?.[0],
    ).toMatchObject({ where: { id: "org-1" } });
    expect(database.invitation.findMany.mock.calls[0]?.[0]).toMatchObject({
      where: { organizationId: "org-1", status: "pending" },
    });
  });

  it("gives an invitation without an end date a null date", async () => {
    database.invitation.findMany.mockResolvedValue([
      {
        id: "invitation-1",
        email: "new@acme.test",
        role: "admin",
        status: "pending",
        expiresAt: null,
      },
    ]);

    const { invitations } = await listOrganizationMembersQuery({});

    expect(invitations).toEqual([
      expect.objectContaining({
        id: "invitation-1",
        email: "new@acme.test",
        role: "admin",
        status: "pending",
        expiresAt: null,
      }),
    ]);
  });

  it.each([
    ["2026-12-23T11:59:59.999Z", true],
    ["2026-12-23T12:00:00.000Z", true],
    ["2026-12-23T12:00:00.001Z", false],
  ])(
    "at 2026-12-23T12:00:00.000Z a pending invitation valid until %s is expired: %s",
    async (expiresAt, expired) => {
      vi.setSystemTime(new Date("2026-12-23T12:00:00.000Z"));
      database.invitation.findMany.mockResolvedValue([
        pendingInvitation(new Date(expiresAt)),
      ]);

      const { invitations } = await listOrganizationMembersQuery({});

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
    database.invitation.findMany.mockResolvedValue([pendingInvitation(null)]);

    const { invitations } = await listOrganizationMembersQuery({});

    expect(invitations[0]).toMatchObject({ expiresAt: null, expired: true });
  });

  it("starts reading the organization, the invitations and the members without waiting for one another", async () => {
    const started: string[] = [];
    const neverAnswers = (name: string) => () => {
      started.push(name);
      return new Promise(() => {});
    };
    database.organization.findUniqueOrThrow.mockImplementation(
      neverAnswers("organization"),
    );
    database.invitation.findMany.mockImplementation(
      neverAnswers("invitations"),
    );
    database.member.findMany.mockImplementation(neverAnswers("members"));
    database.member.count.mockImplementation(neverAnswers("count"));

    void listOrganizationMembersQuery({}).catch((error: unknown) => {
      started.push(String(error));
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(started.toSorted()).toEqual([
      "count",
      "invitations",
      "members",
      "organization",
    ]);
  });
});

describe("listOrganizationMembersQuery when a read fails", () => {
  let logs: LogCapture;

  beforeEach(() => {
    logs = captureLogs();
  });

  afterEach(() => {
    logs.restore();
  });

  it("does not write the search text to the log", async () => {
    database.member.findMany.mockRejectedValue(new Error("DATABASE_DOWN"));
    database.member.count.mockRejectedValue(new Error("DATABASE_DOWN"));
    const consoleCalls: unknown[] = [];
    const consoleSpies = (["log", "info", "warn", "error"] as const).map(
      (method) =>
        vi.spyOn(console, method).mockImplementation((...args) => {
          consoleCalls.push(args);
        }),
    );

    await expect(
      listOrganizationMembersQuery({ search: "nowak-secret" }),
    ).rejects.toThrow("DATABASE_DOWN");
    consoleSpies.forEach((spy) => spy.mockRestore());

    expect(
      inspect([logs.records, consoleCalls], { depth: null }),
    ).not.toContain("nowak-secret");
  });
});

describe("listOrganizationMembersQuery role lists", () => {
  beforeEach(() => {
    foundMembers(MEMBERS);
  });

  it("as owner lists every role but owner for invitations and every other row, and nothing for the own row", async () => {
    const { inviteRoles, rows } = await rolesByMember();

    expect(inviteRoles).toEqual(EVERY_ROLE_BUT_OWNER);
    expect(rows["m-owner"]).toEqual([]);
    expect(rows["m-admin"]).toEqual(EVERY_ROLE_BUT_OWNER);
    expect(rows["m-member"]).toEqual(EVERY_ROLE_BUT_OWNER);
    expect(rows["m-files"]).toEqual(EVERY_ROLE_BUT_OWNER);
    expect(Object.values(rows).flat()).not.toContain("owner");
  });

  it("as admin gives rows the admin can change the admin's list and every other row an empty list", async () => {
    mockGetOrgContext.mockResolvedValue(actor("admin-1", "admin", "admin"));

    await expect(rolesByMember()).resolves.toEqual({
      inviteRoles: ["admin", "member", "office-admin"],
      rows: {
        "m-owner": [],
        "m-admin": [],
        "m-member": ["admin", "member", "office-admin"],
        "m-files": [],
        "m-accountant": [],
        "m-office": ["admin", "member", "office-admin"],
        "m-gone": ["admin", "member", "office-admin"],
      },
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
      expect(rows).toEqual({
        "m-owner": [],
        "m-admin": [],
        "m-member": [],
        "m-files": [],
        "m-accountant": [],
        "m-office": [],
        "m-gone": [],
      });
    },
  );

  it("gives no role to assign or invite with when the context names no member role", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...actor("member-1", "member", "member"),
      memberRole: undefined,
    });

    const { inviteRoles, rows } = await rolesByMember();

    expect(inviteRoles).toEqual([]);
    expect(rows["m-gone"]).toEqual([]);
  });
});

describe("listOrganizationMembersQuery invitations by viewer", () => {
  const PENDING = {
    id: "invitation-1",
    email: "new@acme.test",
    role: "member",
    status: "pending",
    expiresAt: null,
  };

  beforeEach(() => {
    database.invitation.findMany.mockResolvedValue([PENDING]);
  });

  it.each([
    ["an owner", actor("owner-1", "owner", "owner")],
    ["an admin", actor("admin-1", "admin", "admin")],
    [
      "a custom role on the admin base",
      actor("files-1", "admin", "files-admin"),
    ],
    [
      "a global admin who is a plain member",
      { ...actor("root-1", "member", "member"), userRole: "admin" },
    ],
    [
      "a superadmin in service mode",
      {
        ...actor("support-1", "owner", "owner"),
        memberRole: null,
        userRole: "superadmin",
        serviceMode: true,
      },
    ],
  ])("gives them to %s", async (_viewer, context) => {
    mockGetOrgContext.mockResolvedValue(context);

    const { invitations } = await listOrganizationMembersQuery({});

    expect(invitations).toMatchObject([
      { id: "invitation-1", email: "new@acme.test", status: "pending" },
    ]);
  });

  it.each([
    ["a plain member", actor("member-1", "member", "member")],
    [
      "a custom role on the member base",
      actor("accountant-1", "member", "accountant"),
    ],
    ["a removed role", actor("gone-1", "member", "gone")],
    [
      "a context without a member role",
      { ...actor("member-1", "member", "member"), memberRole: undefined },
    ],
  ])("gives none to %s and does not read them", async (_viewer, context) => {
    mockGetOrgContext.mockResolvedValue(context);

    const { invitations, organizationName, members } =
      await listOrganizationMembersQuery({ search: "a" });

    expect(invitations).toEqual([]);
    expect(database.invitation.findMany).not.toHaveBeenCalled();
    expect(organizationName).toBe("Acme");
    expect(members.totalItems).toBe(0);
  });
});
