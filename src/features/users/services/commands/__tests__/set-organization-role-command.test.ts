// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { testId } from "@/test/ids";
import {
  createFakePrisma,
  type FakePrisma,
  type FakeTables,
} from "@/test/fake-prisma";

const { db, mockGetSession, mockGetOrgContext } = vi.hoisted(() => ({
  db: { current: null as unknown as Record<string | symbol, unknown> },
  mockGetSession: vi.fn(),
  mockGetOrgContext: vi.fn(),
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: new Proxy({}, { get: (_target, property) => db.current[property] }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: {
    api: { getSession: mockGetSession },
    options: { secondaryStorage: undefined },
  },
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("@/features/users/__tests__/english-translations"))
      .englishIntlServer,
);
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/gato.config", async () => ({
  default: (
    await import("@/features/users/__tests__/organization-role-fixture")
  ).ROLES_OF_F,
}));
vi.mock("@/server-registry.generated", async () => ({
  gatoConfig: (
    await import("@/features/users/__tests__/organization-role-fixture")
  ).ROLES_OF_F,
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import { revalidatePath } from "next/cache";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { setOrganizationRoleCommand } from "../set-organization-role-command";

const ORG_A = testId("t6-org-a");
const ORG_B = testId("t6-org-b");
const ADMIN = testId("t6-admin");
const SUPERADMIN = testId("t6-superadmin");
const ORG_ADMIN = testId("t6-org-admin");
const ORG_OWNER = testId("t6-org-owner");
const U = testId("t6-u");
const OWNER_U = testId("t6-owner-u");
const ONLY_B = testId("t6-only-b");
const NOBODY = testId("t6-nobody");
const LIST_OWNER = testId("t6-list-owner");
const SPACED_LIST_OWNER = testId("t6-spaced-list-owner");

const MEMBER_U_IN_B = testId("t6-member-u-b");
const MEMBER_U_IN_A = testId("t6-member-u-a");

const RESULTS = {
  roleNotAssignable: {
    success: false,
    code: "users.role-not-assignable",
    error: "This role cannot be assigned here",
  },
  notAMember: {
    success: false,
    code: "users.not-a-member",
    error: "This user is not a member of the organization",
  },
  ownerRoleLocked: {
    success: false,
    code: "users.owner-role-locked",
    error: "The owner's role cannot be changed here",
  },
  failed: {
    success: false,
    code: "users.set-organization-role-failed",
    error: "Could not change the organization role",
  },
  denied: {
    success: false,
    code: "core.denied",
    error: "You do not have permission",
  },
  invalidInput: {
    success: false,
    code: "core.invalid-input",
    error: "Invalid data",
  },
  serviceMode: {
    success: false,
    code: "core.service-mode-confirmation-required",
    error: "Confirm the change in service mode",
  },
  impersonating: {
    success: false,
    code: "core.impersonation-blocked",
    error:
      "This action is not available while you act as another user. Return to your own account first.",
  },
} as const;

const GLOBAL_ADMIN_IN_A = {
  userId: ADMIN,
  organizationId: ORG_A,
  orgRole: "owner",
  memberRole: "owner",
  userRole: "admin",
  serviceMode: false,
  timezone: "Europe/Warsaw",
  impersonatedBy: null,
};

const SUPERADMIN_SERVICE_IN_A = {
  userId: SUPERADMIN,
  organizationId: ORG_A,
  orgRole: "owner",
  memberRole: null,
  userRole: "superadmin",
  serviceMode: true,
  timezone: "Europe/Warsaw",
  impersonatedBy: null,
};

const ORG_ADMIN_IN_A = {
  userId: ORG_ADMIN,
  organizationId: ORG_A,
  orgRole: "admin",
  memberRole: "admin",
  userRole: "user",
  serviceMode: false,
  timezone: "Europe/Warsaw",
  impersonatedBy: null,
};

const ORG_OWNER_IN_A = {
  ...ORG_ADMIN_IN_A,
  userId: ORG_OWNER,
  orgRole: "owner",
  memberRole: "owner",
};

function user(id: string, role = "user") {
  return {
    id,
    email: `${id}@example.com`,
    name: id,
    role,
    banned: false,
    banExpires: null,
  };
}

function member(
  id: string,
  organizationId: string,
  userId: string,
  role: string,
) {
  return { id, organizationId, userId, role, createdAt: new Date(0) };
}

function initialTables(): FakeTables {
  return {
    users: [
      user(ADMIN, "admin"),
      user(SUPERADMIN, "superadmin"),
      user(ORG_ADMIN),
      user(ORG_OWNER),
      user(U),
      user(OWNER_U),
      user(ONLY_B),
      user(NOBODY),
      user(LIST_OWNER),
      user(SPACED_LIST_OWNER),
    ],
    organizations: [
      { id: ORG_B, name: "Org B", slug: "org-b" },
      { id: ORG_A, name: "Org A", slug: "org-a" },
    ],
    members: [
      member(MEMBER_U_IN_B, ORG_B, U, "member"),
      member(testId("t6-member-only-b"), ORG_B, ONLY_B, "member"),
      member(testId("t6-member-owner-u-b"), ORG_B, OWNER_U, "member"),
      member(MEMBER_U_IN_A, ORG_A, U, "member"),
      member(testId("t6-member-admin"), ORG_A, ADMIN, "owner"),
      member(testId("t6-member-org-admin"), ORG_A, ORG_ADMIN, "admin"),
      member(testId("t6-member-org-owner"), ORG_A, ORG_OWNER, "owner"),
      member(testId("t6-member-owner-u"), ORG_A, OWNER_U, "owner"),
      member(testId("t6-member-list"), ORG_A, LIST_OWNER, "owner,member"),
      member(
        testId("t6-member-spaced-list"),
        ORG_A,
        SPACED_LIST_OWNER,
        "member, owner",
      ),
    ],
    sessions: [],
  };
}

let tables: FakeTables;
let prisma: FakePrisma;
const events: {
  name: string;
  organizationId: string;
  payload: unknown;
  rejected: unknown;
}[] = [];

function signIn(
  context: Record<string, unknown>,
  impersonatedBy: string | null = null,
) {
  mockGetSession.mockResolvedValue({
    user: { id: context.userId, role: context.userRole },
    session: impersonatedBy === null ? {} : { impersonatedBy },
  });
  mockGetOrgContext.mockResolvedValue({ ...context, impersonatedBy });
}

function rolesOf(userId: string): Record<string, string> {
  return Object.fromEntries(
    tables.members
      .filter((row) => row.userId === userId)
      .map((row) => [row.organizationId as string, row.role as string]),
  );
}

function roleChangedEvents() {
  return events.filter(
    (event) => event.name === "organizations.member-role-changed",
  );
}

beforeEach(() => {
  const fake = createFakePrisma(initialTables());
  tables = fake.tables;
  prisma = fake.prisma;
  db.current = {
    ...fake.prisma,
    $executeRaw: vi.fn(async () => 0),
    $queryRaw: vi.fn(async () => []),
  };
  (db.current.$transaction as ReturnType<typeof vi.fn>).mockImplementation(
    async (operations: unknown) =>
      typeof operations === "function"
        ? (operations as (client: unknown) => unknown)(db.current)
        : Promise.all(operations as Promise<unknown>[]),
  );
  events.length = 0;
  installDevtoolsSink(
    {
      record: (kind, data) => {
        if (kind === "event") {
          events.push(data as (typeof events)[number]);
        }
      },
    },
    vi.fn(),
  );
  signIn(GLOBAL_ADMIN_IN_A);
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("users.set-organization-role: a global admin changes a member's role", () => {
  it("sets U from member to accountant in A and answers the user id and role", async () => {
    const result = await setOrganizationRoleCommand({
      userId: U,
      role: "accountant",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: U, role: "accountant" },
    });
    expect(rolesOf(U)).toEqual({ [ORG_A]: "accountant", [ORG_B]: "member" });
  });

  it("emits one organizations.member-role-changed in A with previousRole member and role accountant", async () => {
    await setOrganizationRoleCommand({ userId: U, role: "accountant" });

    expect(roleChangedEvents()).toEqual([
      expect.objectContaining({
        organizationId: ORG_A,
        rejected: null,
        payload: {
          memberId: MEMBER_U_IN_A,
          userId: U,
          previousRole: "member",
          role: "accountant",
        },
      }),
    ]);
  });

  it.each(["admin", "office-admin", "files-admin", "trusted-admin"])(
    "a global admin may grant %s",
    async (role) => {
      const result = await setOrganizationRoleCommand({ userId: U, role });

      expect(result).toEqual({ success: true, data: { userId: U, role } });
      expect(rolesOf(U)[ORG_A]).toBe(role);
    },
  );

  it("a second identical call succeeds without a second event", async () => {
    await setOrganizationRoleCommand({ userId: U, role: "accountant" });
    const second = await setOrganizationRoleCommand({
      userId: U,
      role: "accountant",
    });

    expect(second).toEqual({
      success: true,
      data: { userId: U, role: "accountant" },
    });
    expect(roleChangedEvents()).toHaveLength(1);
  });
});

describe("users.set-organization-role: the same role", () => {
  it("answers success for member on a member without writing the row and without an event", async () => {
    Object.freeze(tables.members.find((row) => row.id === MEMBER_U_IN_A));

    const result = await setOrganizationRoleCommand({
      userId: U,
      role: "member",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: U, role: "member" },
    });
    expect(rolesOf(U)).toEqual({ [ORG_A]: "member", [ORG_B]: "member" });
    expect(roleChangedEvents()).toEqual([]);
  });
});

describe("users.set-organization-role: roles that cannot be assigned", () => {
  it.each(["owner", "boss", "admin,member", "owner,member", "Accountant"])(
    "refuses %s as not assignable, keeps the row and emits nothing",
    async (role) => {
      const result = await setOrganizationRoleCommand({ userId: U, role });

      expect(result).toEqual(RESULTS.roleNotAssignable);
      expect(rolesOf(U)).toEqual({ [ORG_A]: "member", [ORG_B]: "member" });
      expect(roleChangedEvents()).toEqual([]);
    },
  );
});

describe("users.set-organization-role: the owner's role is locked", () => {
  it.each(["member", "admin", "accountant"])(
    "refuses to change an owner of A to %s",
    async (role) => {
      const result = await setOrganizationRoleCommand({
        userId: OWNER_U,
        role,
      });

      expect(result).toEqual(RESULTS.ownerRoleLocked);
      expect(rolesOf(OWNER_U)).toEqual({
        [ORG_A]: "owner",
        [ORG_B]: "member",
      });
      expect(roleChangedEvents()).toEqual([]);
    },
  );

  it.each([
    [LIST_OWNER, "owner,member"],
    [SPACED_LIST_OWNER, "member, owner"],
  ])(
    "treats a stored role list containing owner (%s: %s) as owner",
    async (userId, stored) => {
      const result = await setOrganizationRoleCommand({
        userId,
        role: "accountant",
      });

      expect(result).toEqual(RESULTS.ownerRoleLocked);
      expect(rolesOf(userId)).toEqual({ [ORG_A]: stored });
      expect(roleChangedEvents()).toEqual([]);
    },
  );
});

describe("users.set-organization-role: membership in the active organization", () => {
  it("a user who is a member of B only is not a member of A, and B's row stays member", async () => {
    const result = await setOrganizationRoleCommand({
      userId: ONLY_B,
      role: "accountant",
    });

    expect(result).toEqual(RESULTS.notAMember);
    expect(rolesOf(ONLY_B)).toEqual({ [ORG_B]: "member" });
    expect(roleChangedEvents()).toEqual([]);
  });

  it("a user without any membership is not a member", async () => {
    const result = await setOrganizationRoleCommand({
      userId: NOBODY,
      role: "accountant",
    });

    expect(result).toEqual(RESULTS.notAMember);
    expect(tables.members.filter((row) => row.userId === NOBODY)).toEqual([]);
  });

  it("changes only A's row of a user who is a member of A and B", async () => {
    await setOrganizationRoleCommand({ userId: U, role: "office-admin" });

    expect(rolesOf(U)).toEqual({ [ORG_A]: "office-admin", [ORG_B]: "member" });
  });

  it("an owner in A who is a plain member of B is still locked in A and untouched in B", async () => {
    const result = await setOrganizationRoleCommand({
      userId: OWNER_U,
      role: "admin",
    });

    expect(result).toEqual(RESULTS.ownerRoleLocked);
    expect(rolesOf(OWNER_U)).toEqual({ [ORG_A]: "owner", [ORG_B]: "member" });
  });
});

describe("users.set-organization-role: who may call it", () => {
  it.each([
    ["an organization admin", ORG_ADMIN_IN_A],
    ["an organization owner", ORG_OWNER_IN_A],
  ])(
    "%s without a global admin role is denied and nothing changes",
    async (_label, context) => {
      signIn(context);

      const result = await setOrganizationRoleCommand({
        userId: U,
        role: "office-admin",
      });

      expect(result).toEqual(RESULTS.denied);
      expect(rolesOf(U)).toEqual({ [ORG_A]: "member", [ORG_B]: "member" });
      expect(roleChangedEvents()).toEqual([]);
    },
  );

  it("an impersonating global admin is blocked and nothing changes", async () => {
    signIn(GLOBAL_ADMIN_IN_A, SUPERADMIN);

    const result = await setOrganizationRoleCommand({
      userId: U,
      role: "accountant",
    });

    expect(result).toEqual(RESULTS.impersonating);
    expect(rolesOf(U)).toEqual({ [ORG_A]: "member", [ORG_B]: "member" });
    expect(roleChangedEvents()).toEqual([]);
  });

  it("without a session the command fails and nothing changes", async () => {
    mockGetSession.mockResolvedValue(null);
    mockGetOrgContext.mockRejectedValue(new Error("NEXT_REDIRECT"));

    const result = await setOrganizationRoleCommand({
      userId: U,
      role: "accountant",
    });

    expect(result.success).toBe(false);
    expect(rolesOf(U)).toEqual({ [ORG_A]: "member", [ORG_B]: "member" });
    expect(roleChangedEvents()).toEqual([]);
  });
});

describe("users.set-organization-role: service mode", () => {
  beforeEach(() => {
    signIn(SUPERADMIN_SERVICE_IN_A);
  });

  it("a superadmin without membership and without confirmation must confirm, and nothing changes", async () => {
    const result = await setOrganizationRoleCommand({
      userId: U,
      role: "accountant",
    });

    expect(result).toEqual(RESULTS.serviceMode);
    expect(rolesOf(U)).toEqual({ [ORG_A]: "member", [ORG_B]: "member" });
  });

  it("a confirmation for A lets the change through", async () => {
    const result = await setOrganizationRoleCommand(
      { userId: U, role: "accountant" },
      { serviceModeConfirmed: true, organizationId: ORG_A },
    );

    expect(result).toEqual({
      success: true,
      data: { userId: U, role: "accountant" },
    });
    expect(rolesOf(U)).toEqual({ [ORG_A]: "accountant", [ORG_B]: "member" });
  });

  it("a confirmation for B is refused and nothing changes", async () => {
    const result = await setOrganizationRoleCommand(
      { userId: U, role: "accountant" },
      { serviceModeConfirmed: true, organizationId: ORG_B },
    );

    expect(result).toEqual(RESULTS.serviceMode);
    expect(rolesOf(U)).toEqual({ [ORG_A]: "member", [ORG_B]: "member" });
  });
});

describe("users.set-organization-role: invalid input", () => {
  it.each([
    ["an empty object", {}],
    ["null", null],
    ["a user id that is not an id", { userId: "u1", role: "accountant" }],
    ["an empty role", { userId: U, role: "" }],
    ["a role of 65 characters", { userId: U, role: "r".repeat(65) }],
    ["an array role", { userId: U, role: ["accountant"] }],
  ])(
    "answers invalid data for %s and changes nothing",
    async (_label, input) => {
      const result = await setOrganizationRoleCommand(input);

      expect(result).toEqual(RESULTS.invalidInput);
      expect(rolesOf(U)).toEqual({ [ORG_A]: "member", [ORG_B]: "member" });
    },
  );
});

describe("users.set-organization-role: a failing database", () => {
  it("answers the set-organization-role failure and emits nothing", async () => {
    const down = async () => {
      throw new Error("database unavailable");
    };
    const failing = {
      ...prisma.member,
      findFirst: vi.fn(down),
      findUnique: vi.fn(down),
      findFirstOrThrow: vi.fn(down),
      findUniqueOrThrow: vi.fn(down),
      findMany: vi.fn(down),
      update: vi.fn(down),
      updateMany: vi.fn(down),
    };
    db.current = {
      ...db.current,
      member: failing,
      $transaction: vi.fn(down),
    };

    const result = await setOrganizationRoleCommand({
      userId: U,
      role: "accountant",
    });

    expect(result).toEqual(RESULTS.failed);
    expect(roleChangedEvents()).toEqual([]);
  });
});

describe("users.set-organization-role: the row changes between the read and the write", () => {
  function becomesOwnerAfterTheRead() {
    const row = tables.members.find((entry) => entry.id === MEMBER_U_IN_A);
    const readsU = (args: unknown, found: unknown) => {
      const where = (args as { where?: { userId?: unknown } } | undefined)
        ?.where;
      const rows = Array.isArray(found) ? found : [found];
      return (
        where?.userId === U ||
        rows.some(
          (entry) =>
            (entry as { id?: unknown } | null)?.id === MEMBER_U_IN_A ||
            (entry as { userId?: unknown } | null)?.userId === U,
        )
      );
    };
    const wrap =
      (read: (args: unknown) => Promise<unknown>) => async (args: unknown) => {
        const found = await read(args);
        if (row && readsU(args, found)) {
          row.role = "owner";
        }
        return found;
      };
    const original = prisma.member as unknown as Record<
      string,
      (args: unknown) => Promise<unknown>
    >;
    db.current = {
      ...db.current,
      member: {
        ...prisma.member,
        findFirst: vi.fn(wrap(original.findFirst!)),
        findUnique: vi.fn(wrap(original.findUnique!)),
        findFirstOrThrow: vi.fn(wrap(original.findFirstOrThrow!)),
        findUniqueOrThrow: vi.fn(wrap(original.findUniqueOrThrow!)),
        findMany: vi.fn(wrap(original.findMany!)),
      },
    };
  }

  it("refuses with the set-organization-role failure, keeps the new owner row and emits nothing", async () => {
    becomesOwnerAfterTheRead();

    const result = await setOrganizationRoleCommand({
      userId: U,
      role: "accountant",
    });

    expect(result).toEqual(RESULTS.failed);
    expect(rolesOf(U)).toEqual({ [ORG_A]: "owner", [ORG_B]: "member" });
    expect(roleChangedEvents()).toEqual([]);
  });
});

describe("users.set-organization-role: refreshing the users page", () => {
  it("refreshes /users after a successful change", async () => {
    await setOrganizationRoleCommand({ userId: U, role: "accountant" });

    expect(vi.mocked(revalidatePath)).toHaveBeenCalledWith("/users");
  });

  it("does not refresh /users when the owner's role is locked", async () => {
    await setOrganizationRoleCommand({ userId: OWNER_U, role: "admin" });

    expect(vi.mocked(revalidatePath)).not.toHaveBeenCalled();
  });

  it("does not refresh /users when the role is not assignable", async () => {
    await setOrganizationRoleCommand({ userId: U, role: "owner" });

    expect(vi.mocked(revalidatePath)).not.toHaveBeenCalled();
  });
});

describe("users.set-organization-role: a stored role longer than 64 characters", () => {
  const LONG = testId("t6-long-role");
  const STORED = "r".repeat(65);

  beforeEach(() => {
    tables.users.push(user(LONG));
    tables.members.push(
      member(testId("t6-member-long-role"), ORG_A, LONG, STORED),
    );
  });

  it("refuses with the set-organization-role failure, keeps the row and emits nothing", async () => {
    const result = await setOrganizationRoleCommand({
      userId: LONG,
      role: "accountant",
    });

    expect(result).toEqual(RESULTS.failed);
    expect(rolesOf(LONG)).toEqual({ [ORG_A]: STORED });
    expect(roleChangedEvents()).toEqual([]);
    expect(vi.mocked(revalidatePath)).not.toHaveBeenCalled();
  });
});

describe("users.set-organization-role: a stored role of exactly 64 characters", () => {
  const EDGE = testId("t6-edge-role");
  const EDGE_MEMBER = testId("t6-member-edge-role");
  const STORED = "r".repeat(64);

  beforeEach(() => {
    tables.users.push(user(EDGE));
    tables.members.push(member(EDGE_MEMBER, ORG_A, EDGE, STORED));
  });

  it("can still be changed to accountant, answering success and emitting one event with the stored role as previousRole", async () => {
    const result = await setOrganizationRoleCommand({
      userId: EDGE,
      role: "accountant",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: EDGE, role: "accountant" },
    });
    expect(rolesOf(EDGE)).toEqual({ [ORG_A]: "accountant" });
    expect(roleChangedEvents()).toEqual([
      expect.objectContaining({
        organizationId: ORG_A,
        rejected: null,
        payload: {
          memberId: EDGE_MEMBER,
          userId: EDGE,
          previousRole: STORED,
          role: "accountant",
        },
      }),
    ]);
  });
});
