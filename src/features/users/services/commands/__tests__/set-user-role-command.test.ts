// @vitest-environment node
import { testId } from "@/test/ids";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RegisteredCommandHook } from "@/shared/lib/commands/define-command";

const {
  mockPrisma,
  mockTx,
  mockGetSession,
  mockGetOrgContext,
  mockLogger,
  mockRevalidatePath,
  authOptions,
  hookStore,
  timeline,
} = vi.hoisted(() => ({
  mockTx: {
    user: { updateMany: vi.fn(), count: vi.fn() },
    session: { deleteMany: vi.fn() },
    $executeRaw: vi.fn(),
  },
  mockPrisma: {
    user: { findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    session: { deleteMany: vi.fn() },
    $transaction: vi.fn(),
  },
  mockGetSession: vi.fn(),
  mockGetOrgContext: vi.fn(),
  mockLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
  mockRevalidatePath: vi.fn(),
  authOptions: { secondaryStorage: undefined as unknown },
  hookStore: { entries: [] as RegisteredCommandHook[] },
  timeline: [] as string[],
}));

vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession }, options: authOptions },
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));
vi.mock("next/cache", () => ({ revalidatePath: mockRevalidatePath }));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("./users-translations-double")).nextIntlServerDouble,
);
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: hookStore.entries,
  moduleEvents: [],
  moduleSubscribers: [],
}));

import { DomainError } from "@/shared/utils/error-handling";
import { setUserRoleCommand } from "../set-user-role-command";
import {
  ADMIN_CONTEXT,
  FAILURES,
  LOCALES,
  MEMBER_CONTEXT,
  ORG_ID,
  OWNER_CONTEXT,
  SERVICE_MODE_RESULT,
  SERVICE_MODE_RESULTS,
  SESSION_OF,
  SUPERADMIN_MEMBER_CONTEXT,
  SUPERADMIN_SERVICE_CONTEXT,
} from "./account-command-fixtures";
import {
  translationCalls,
  translationState,
} from "./users-translations-double";

const NOW = new Date("2026-12-07T10:00:00.000Z");

const PLAIN_USER = {
  id: testId("u1"),
  email: "u1@example.com",
  role: "user",
  banned: false,
  banExpires: null,
};

const ADMIN_TARGET = { ...PLAIN_USER, id: testId("a2"), role: "admin" };

function signIn(
  session: (typeof SESSION_OF)[keyof typeof SESSION_OF],
  context: Record<string, unknown>,
  impersonatedBy: string | null = null,
) {
  mockGetSession.mockResolvedValue({
    user: session.user,
    session: impersonatedBy === null ? {} : { impersonatedBy },
  });
  mockGetOrgContext.mockResolvedValue({ ...context, impersonatedBy });
}

function writeCalls(): unknown[] {
  return [
    ...mockPrisma.$transaction.mock.calls,
    ...mockTx.user.updateMany.mock.calls,
    ...mockPrisma.user.updateMany.mock.calls,
    ...mockPrisma.user.update.mock.calls,
  ];
}

function expectNothingWritten() {
  expect(writeCalls()).toEqual([]);
  expect(mockRevalidatePath).not.toHaveBeenCalled();
}

function sessionDeleteNaming(userId: string) {
  return {
    where: expect.toSatisfy((where: unknown) =>
      JSON.stringify(where).includes(`"userId":"${userId}"`),
    ),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  hookStore.entries.length = 0;
  timeline.length = 0;
  authOptions.secondaryStorage = undefined;
  translationState.locale = "pl";
  translationState.reject = false;
  translationCalls.length = 0;
  signIn(SESSION_OF.admin, ADMIN_CONTEXT);
  mockPrisma.user.findUnique.mockResolvedValue(PLAIN_USER);
  mockPrisma.$transaction.mockImplementation(
    async (work: (tx: typeof mockTx) => Promise<unknown>) => work(mockTx),
  );
  mockTx.$executeRaw.mockReset();
  mockTx.user.count.mockReset();
  mockTx.$executeRaw.mockImplementation(async () => {
    timeline.push("lock");
    return 0;
  });
  mockTx.user.count.mockImplementation(async () => {
    timeline.push("count");
    return 1;
  });
  mockTx.user.updateMany.mockImplementation(async () => {
    timeline.push("update");
    return { count: 1 };
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("users.set-role: success", () => {
  it("an admin promotes a plain user to admin: result and one row write by id inside the transaction", async () => {
    const result = await setUserRoleCommand({
      userId: testId("u1"),
      role: "admin",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: testId("u1"), role: "admin" },
    });
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    expect(mockTx.user.updateMany).toHaveBeenCalledTimes(1);
    expect(mockTx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: testId("u1") }),
        data: { role: "admin" },
      }),
    );
    expect(mockPrisma.user.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it("an admin demotes an admin to user when another active admin remains: lock, count, then the write", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(ADMIN_TARGET);
    mockTx.user.count.mockResolvedValue(1);

    const result = await setUserRoleCommand({
      userId: testId("a2"),
      role: "user",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: testId("a2"), role: "user" },
    });
    expect(timeline).toEqual(["lock", "update"]);
    expect(mockTx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { role: "user" } }),
    );
  });

  it("counts the other active admins excluding the target when demoting an admin", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(ADMIN_TARGET);
    const order: string[] = [];
    mockTx.$executeRaw.mockImplementation(async () => {
      order.push("lock");
      return 0;
    });
    mockTx.user.count.mockImplementation(async () => {
      order.push("count");
      return 1;
    });
    mockTx.user.updateMany.mockImplementation(async () => {
      order.push("update");
      return { count: 1 };
    });

    await setUserRoleCommand({ userId: testId("a2"), role: "user" });

    expect(order).toEqual(["lock", "count", "update"]);
    expect(mockTx.user.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { not: testId("a2") } }),
      }),
    );
  });

  it("revalidates the users page once", async () => {
    await setUserRoleCommand({ userId: testId("u1"), role: "admin" });

    expect(mockRevalidatePath).toHaveBeenCalledTimes(1);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/users");
  });

  it("does not touch the translations for a success result", async () => {
    await setUserRoleCommand({ userId: testId("u1"), role: "admin" });

    expect(translationCalls).toEqual([]);
  });

  it("a superadmin grants the superadmin role to a plain user", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);

    const result = await setUserRoleCommand({
      userId: testId("u1"),
      role: "superadmin",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: testId("u1"), role: "superadmin" },
    });
    expect(mockTx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { role: "superadmin" } }),
    );
  });

  it("a superadmin demotes another superadmin to user when an admin remains", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
    mockPrisma.user.findUnique.mockResolvedValue({
      ...PLAIN_USER,
      id: testId("s2"),
      role: "superadmin",
    });
    mockTx.user.count.mockResolvedValue(1);

    const result = await setUserRoleCommand({
      userId: testId("s2"),
      role: "user",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: testId("s2"), role: "user" },
    });
  });

  it("an admin's write excludes superadmin rows, a superadmin's does not", async () => {
    await setUserRoleCommand({ userId: testId("u1"), role: "admin" });
    const adminWhere = JSON.stringify(
      mockTx.user.updateMany.mock.calls[0]?.[0]?.where,
    );

    vi.clearAllMocks();
    signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
    mockPrisma.user.findUnique.mockResolvedValue(PLAIN_USER);
    mockPrisma.$transaction.mockImplementation(
      async (work: (tx: typeof mockTx) => Promise<unknown>) => work(mockTx),
    );
    mockTx.user.updateMany.mockResolvedValue({ count: 1 });
    await setUserRoleCommand({ userId: testId("u1"), role: "admin" });
    const superadminWhere = JSON.stringify(
      mockTx.user.updateMany.mock.calls[0]?.[0]?.where,
    );

    expect(adminWhere).toContain("superadmin");
    expect(superadminWhere).not.toContain("superadmin");
  });
});

describe("users.set-role: last active admin", () => {
  beforeEach(() => {
    mockPrisma.user.findUnique.mockResolvedValue(ADMIN_TARGET);
    mockTx.user.count.mockResolvedValue(0);
  });

  it.each(LOCALES)(
    "refuses to demote the last active admin to user with the last admin message under %s and writes nothing",
    async (locale) => {
      translationState.locale = locale;

      const result = await setUserRoleCommand({
        userId: testId("a2"),
        role: "user",
      });

      expect(result).toEqual(FAILURES.lastAdmin[locale]);
      expect(mockTx.user.updateMany).not.toHaveBeenCalled();
      expect(mockLogger.info).not.toHaveBeenCalled();
      expect(mockLogger.error).not.toHaveBeenCalled();
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    },
  );

  it("takes the lock before the count even when the answer is a refusal", async () => {
    mockTx.user.count.mockImplementation(async () => {
      timeline.push("count");
      return 0;
    });

    await setUserRoleCommand({ userId: testId("a2"), role: "user" });

    expect(timeline).toEqual(["lock", "count"]);
  });

  it("refuses to demote the last superadmin target to user for a superadmin actor", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
    mockPrisma.user.findUnique.mockResolvedValue({
      ...PLAIN_USER,
      id: testId("s2"),
      role: "superadmin",
    });

    const result = await setUserRoleCommand({
      userId: testId("s2"),
      role: "user",
    });

    expect(result).toEqual(FAILURES.lastAdmin.pl);
    expect(mockTx.user.updateMany).not.toHaveBeenCalled();
  });

  it("treats a stored role that contains admin as a global admin when demoting", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...ADMIN_TARGET,
      role: "user,admin",
    });

    const result = await setUserRoleCommand({
      userId: testId("a2"),
      role: "user",
    });

    expect(result).toEqual(FAILURES.lastAdmin.pl);
  });

  it("changing an admin to admin is not a loss of an admin even when nobody else is left", async () => {
    const result = await setUserRoleCommand({
      userId: testId("a2"),
      role: "admin",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: testId("a2"), role: "admin" },
    });
    expect(mockTx.user.updateMany).toHaveBeenCalledTimes(1);
  });

  it("promoting an admin to superadmin is not a loss of an admin even when nobody else is left", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);

    const result = await setUserRoleCommand({
      userId: testId("a2"),
      role: "superadmin",
    });

    expect(result.success).toBe(true);
    expect(mockTx.user.updateMany).toHaveBeenCalledTimes(1);
  });

  it("demoting a superadmin to admin is not a loss of an admin even when nobody else is left", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
    mockPrisma.user.findUnique.mockResolvedValue({
      ...PLAIN_USER,
      id: testId("s2"),
      role: "superadmin",
    });

    const result = await setUserRoleCommand({
      userId: testId("s2"),
      role: "admin",
    });

    expect(result.success).toBe(true);
    expect(mockTx.user.updateMany).toHaveBeenCalledTimes(1);
  });

  it("promoting a plain user never consults the admin count", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(PLAIN_USER);

    const result = await setUserRoleCommand({
      userId: testId("u1"),
      role: "admin",
    });

    expect(result.success).toBe(true);
    expect(mockTx.user.count).not.toHaveBeenCalled();
  });

  it("setting a plain user to user is accepted without the count", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(PLAIN_USER);

    const result = await setUserRoleCommand({
      userId: testId("u1"),
      role: "user",
    });

    expect(result.success).toBe(true);
    expect(mockTx.user.count).not.toHaveBeenCalled();
  });

  it("refuses self-demotion as self before the lock or the count", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...ADMIN_TARGET,
      id: testId("a1"),
    });

    const result = await setUserRoleCommand({
      userId: testId("a1"),
      role: "user",
    });

    expect(result).toEqual(FAILURES.self.pl);
    expect(mockTx.$executeRaw).not.toHaveBeenCalled();
    expect(mockTx.user.count).not.toHaveBeenCalled();
    expectNothingWritten();
  });

  it("a failing count surfaces as the set-role failure with nothing written", async () => {
    mockTx.user.count.mockRejectedValue(new Error("count failed"));

    const result = await setUserRoleCommand({
      userId: testId("a2"),
      role: "user",
    });

    expect(result).toEqual(FAILURES.setRoleFailed.pl);
    expect(mockTx.user.updateMany).not.toHaveBeenCalled();
  });
});

describe("users.set-role: compare and set on the role that was read", () => {
  it.each(["user", "admin"])(
    "the write filters on the stored role %s that the decision was based on",
    async (storedRole) => {
      mockPrisma.user.findUnique.mockResolvedValue({
        ...PLAIN_USER,
        id: testId("t1"),
        role: storedRole,
      });

      await setUserRoleCommand({ userId: testId("t1"), role: "admin" });

      expect(mockTx.user.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: testId("t1"),
            role: storedRole,
          }),
        }),
      );
    },
  );

  it("a target promoted between the read and the write matches no row: the set-role failure and no revalidation", async () => {
    mockTx.user.updateMany.mockResolvedValue({ count: 0 });

    const result = await setUserRoleCommand({
      userId: testId("u1"),
      role: "user",
    });

    expect(result).toEqual(FAILURES.setRoleFailed.pl);
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it("an admin actor's write keeps excluding any stored role that contains superadmin", async () => {
    await setUserRoleCommand({ userId: testId("u1"), role: "admin" });

    expect(mockTx.user.updateMany.mock.calls[0]?.[0]?.where).toMatchObject({
      NOT: { role: { contains: "superadmin" } },
    });
  });
});

describe("users.set-role: granting superadmin", () => {
  it.each(LOCALES)(
    "an admin granting superadmin to a plain user is refused as a service account matter under %s and nothing is written",
    async (locale) => {
      translationState.locale = locale;

      const result = await setUserRoleCommand({
        userId: testId("u1"),
        role: "superadmin",
      });

      expect(result).toEqual(FAILURES.superadminTarget[locale]);
      expectNothingWritten();
    },
  );

  it("an admin granting superadmin to an admin is refused", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(ADMIN_TARGET);

    const result = await setUserRoleCommand({
      userId: testId("a2"),
      role: "superadmin",
    });

    expect(result).toEqual(FAILURES.superadminTarget.pl);
    expectNothingWritten();
  });
});

describe("users.set-role: failures", () => {
  it.each(LOCALES)(
    "a failing transaction answers the set-role failure under %s with no revalidation",
    async (locale) => {
      translationState.locale = locale;
      mockTx.user.updateMany.mockRejectedValue(new Error("db down"));

      const result = await setUserRoleCommand({
        userId: testId("u1"),
        role: "admin",
      });

      expect(result).toEqual(FAILURES.setRoleFailed[locale]);
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    },
  );

  it("a failing lock answers the set-role failure with nothing written", async () => {
    mockTx.$executeRaw.mockRejectedValue(new Error("lock failed"));

    const result = await setUserRoleCommand({
      userId: testId("u1"),
      role: "admin",
    });

    expect(result).toEqual(FAILURES.setRoleFailed.pl);
    expect(mockTx.user.updateMany).not.toHaveBeenCalled();
  });

  it("a write that matches no row is reported as the set-role failure and not as success", async () => {
    mockTx.user.updateMany.mockResolvedValue({ count: 0 });

    const result = await setUserRoleCommand({
      userId: testId("u1"),
      role: "admin",
    });

    expect(result).toEqual(FAILURES.setRoleFailed.pl);
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });
});

describe("users.set-role: access and refusals", () => {
  describe.each(LOCALES)("locale %s", (locale) => {
    beforeEach(() => {
      translationState.locale = locale;
    });

    it("an admin acting on their own account is refused", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        ...PLAIN_USER,
        id: testId("a1"),
        role: "admin",
      });

      const result = await setUserRoleCommand({
        userId: testId("a1"),
        role: "user",
      });

      expect(result).toEqual(FAILURES.self[locale]);
      expectNothingWritten();
    });

    it("a superadmin acting on their own account is refused", async () => {
      signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
      mockPrisma.user.findUnique.mockResolvedValue({
        ...PLAIN_USER,
        id: testId("s1"),
        role: "superadmin",
      });

      const result = await setUserRoleCommand({
        userId: testId("s1"),
        role: "admin",
      });

      expect(result).toEqual(FAILURES.self[locale]);
      expectNothingWritten();
    });

    it("an admin acting on a superadmin is refused", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        ...PLAIN_USER,
        id: testId("s2"),
        role: "superadmin",
      });

      const result = await setUserRoleCommand({
        userId: testId("s2"),
        role: "user",
      });

      expect(result).toEqual(FAILURES.superadminTarget[locale]);
      expectNothingWritten();
    });

    it("an unknown user id is reported as not found", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      const result = await setUserRoleCommand({
        userId: testId("ghost"),
        role: "admin",
      });

      expect(result).toEqual(FAILURES.userNotFound[locale]);
      expectNothingWritten();
    });

    it.each([
      ["a member", SESSION_OF.member, MEMBER_CONTEXT],
      ["an organization owner", SESSION_OF.owner, OWNER_CONTEXT],
    ] as const)(
      "%s without a global admin role is denied and nothing is read or written",
      async (_label, session, context) => {
        signIn(session, context);

        const result = await setUserRoleCommand({
          userId: testId("u1"),
          role: "admin",
        });

        expect(result).toEqual(FAILURES.denied[locale]);
        expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
        expectNothingWritten();
      },
    );

    it("a session whose role still says admin but whose context says user is denied", async () => {
      signIn(SESSION_OF.admin, { ...ADMIN_CONTEXT, userRole: "user" });

      const result = await setUserRoleCommand({
        userId: testId("u1"),
        role: "admin",
      });

      expect(result).toEqual(FAILURES.denied[locale]);
      expectNothingWritten();
    });

    it("an impersonation session is refused before anything is read", async () => {
      signIn(SESSION_OF.admin, ADMIN_CONTEXT, testId("s1"));

      const result = await setUserRoleCommand({
        userId: testId("u1"),
        role: "admin",
      });

      expect(result).toEqual(FAILURES.impersonating[locale]);
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
      expectNothingWritten();
    });
  });

  it("no session at all fails and nothing is read or written", async () => {
    mockGetSession.mockResolvedValue(null);
    mockGetOrgContext.mockRejectedValue(new Error("NEXT_REDIRECT"));

    const result = await setUserRoleCommand({
      userId: testId("u1"),
      role: "admin",
    });

    expect(result.success).toBe(false);
    expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
    expectNothingWritten();
  });

  describe("service mode", () => {
    beforeEach(() => {
      signIn(SESSION_OF.superadmin, SUPERADMIN_SERVICE_CONTEXT);
    });

    it.each(LOCALES)(
      "a superadmin without membership and without confirmation gets the core text under %s, and nothing is read",
      async (locale) => {
        translationState.locale = locale;

        const result = await setUserRoleCommand({
          userId: testId("u1"),
          role: "admin",
        });

        expect(result).toEqual(SERVICE_MODE_RESULTS[locale]);
        expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
        expectNothingWritten();
      },
    );

    it("a confirmation for the active organization succeeds", async () => {
      const result = await setUserRoleCommand(
        { userId: testId("u1"), role: "admin" },
        { serviceModeConfirmed: true, organizationId: ORG_ID },
      );

      expect(result).toEqual({
        success: true,
        data: { userId: testId("u1"), role: "admin" },
      });
    });

    it("a confirmation for another organization is refused", async () => {
      const result = await setUserRoleCommand(
        { userId: testId("u1"), role: "admin" },
        { serviceModeConfirmed: true, organizationId: testId("org-2") },
      );

      expect(result).toEqual(SERVICE_MODE_RESULT);
      expectNothingWritten();
    });

    it("a confirmation that does not say it is confirmed is refused", async () => {
      const result = await setUserRoleCommand(
        { userId: testId("u1"), role: "admin" },
        { serviceModeConfirmed: false, organizationId: ORG_ID },
      );

      expect(result).toEqual(SERVICE_MODE_RESULT);
      expectNothingWritten();
    });
  });

  it("an admin who is a member needs no confirmation, but a stale one for another organization is refused", async () => {
    const result = await setUserRoleCommand(
      { userId: testId("u1"), role: "admin" },
      { serviceModeConfirmed: true, organizationId: testId("org-2") },
    );

    expect(result).toEqual(SERVICE_MODE_RESULT);
    expectNothingWritten();
  });
});

describe("users.set-role: invalid input", () => {
  it.each(LOCALES)(
    "is reported as invalid data under %s and nothing is read or written",
    async (locale) => {
      translationState.locale = locale;
      const invalidInputs: unknown[] = [
        {},
        null,
        testId("u1"),
        { userId: testId("u1") },
        { role: "admin" },
        { userId: "", role: "admin" },
        { userId: 1, role: "admin" },
        { userId: testId("u1"), role: "owner" },
        { userId: testId("u1"), role: "member" },
        { userId: testId("u1"), role: "" },
        { userId: testId("u1"), role: "Admin" },
        { userId: testId("u1"), role: "user,superadmin" },
        { userId: testId("u1"), role: "admin,user" },
        { userId: testId("u1"), role: ["admin"] },
        { userId: testId("u1"), role: ["user", "superadmin"] },
        { userId: testId("u1"), role: null },
        { userId: testId("u1"), role: 7 },
      ];

      for (const input of invalidInputs) {
        const result = await setUserRoleCommand(input);

        expect(result).toEqual(FAILURES.invalidInput[locale]);
      }
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
      expectNothingWritten();
    },
  );

  it.each(["user", "admin"])("role %s is accepted", async (role) => {
    const result = await setUserRoleCommand({ userId: testId("u1"), role });

    expect(result).toEqual({
      success: true,
      data: { userId: testId("u1"), role },
    });
  });
});

describe("users.set-role: a before hook", () => {
  it.each(LOCALES)(
    "that throws a DomainError is surfaced under %s and nothing is written",
    async (locale) => {
      translationState.locale = locale;
      hookStore.entries.push({
        module: "users",
        command: "users.set-role",
        hook: {
          id: "users.role-guard",
          before: () => {
            throw new DomainError("Rola zablokowana");
          },
        },
      });

      const result = await setUserRoleCommand({
        userId: testId("u1"),
        role: "admin",
      });

      expect(result).toEqual({ success: false, error: "Rola zablokowana" });
      expectNothingWritten();
    },
  );
});

describe("users.set-role: a role change revokes the target's sessions", () => {
  beforeEach(() => {
    mockTx.session.deleteMany.mockImplementation(async () => {
      timeline.push("purge");
      return { count: 2 };
    });
  });

  it("deletes every session of the target in the same transaction after the role write", async () => {
    await setUserRoleCommand({ userId: testId("u1"), role: "admin" });

    expect(mockTx.session.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockTx.session.deleteMany.mock.calls).toEqual([
      [sessionDeleteNaming(testId("u1"))],
    ]);
    expect(mockPrisma.session.deleteMany).not.toHaveBeenCalled();
    expect(timeline).toEqual(["lock", "update", "purge"]);
  });

  it("deletes the sessions of a demoted admin", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(ADMIN_TARGET);

    const result = await setUserRoleCommand({
      userId: testId("a2"),
      role: "user",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: testId("a2"), role: "user" },
    });
    expect(mockTx.session.deleteMany.mock.calls).toEqual([
      [sessionDeleteNaming(testId("a2"))],
    ]);
  });

  it("deletes nothing when the role write matched no row", async () => {
    mockTx.user.updateMany.mockResolvedValue({ count: 0 });

    const result = await setUserRoleCommand({
      userId: testId("u1"),
      role: "admin",
    });

    expect(result).toEqual(FAILURES.setRoleFailed.pl);
    expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
    expect(mockPrisma.session.deleteMany).not.toHaveBeenCalled();
  });

  it("deletes nothing when the role write throws", async () => {
    mockTx.user.updateMany.mockRejectedValue(new Error("db down"));

    const result = await setUserRoleCommand({
      userId: testId("u1"),
      role: "admin",
    });

    expect(result).toEqual(FAILURES.setRoleFailed.pl);
    expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
  });

  it("deletes nothing when demoting the last active admin is refused", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(ADMIN_TARGET);
    mockTx.user.count.mockResolvedValue(0);

    const result = await setUserRoleCommand({
      userId: testId("a2"),
      role: "user",
    });

    expect(result).toEqual(FAILURES.lastAdmin.pl);
    expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
  });

  it("a failing session delete fails the command as the set-role failure with no revalidation", async () => {
    mockTx.session.deleteMany.mockRejectedValue(new Error("purge failed"));

    const result = await setUserRoleCommand({
      userId: testId("u1"),
      role: "admin",
    });

    expect(result).toEqual(FAILURES.setRoleFailed.pl);
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it("deletes nothing when the new role equals the stored one", async () => {
    const result = await setUserRoleCommand({
      userId: testId("u1"),
      role: "user",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: testId("u1"), role: "user" },
    });
    expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
    expect(mockPrisma.session.deleteMany).not.toHaveBeenCalled();
  });

  it("deletes nothing for a same-role request on an admin", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(ADMIN_TARGET);

    await setUserRoleCommand({ userId: testId("a2"), role: "admin" });

    expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
  });

  it("deletes nothing when the actor targets their own account", async () => {
    await setUserRoleCommand({ userId: testId("a1"), role: "user" });

    expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
    expect(mockPrisma.session.deleteMany).not.toHaveBeenCalled();
  });
});
