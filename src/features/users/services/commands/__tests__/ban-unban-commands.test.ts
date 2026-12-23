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
  emitted,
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
  emitted: [] as unknown[],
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
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "users.banned": {
          id: "probe.banned",
          run: (event: unknown) => {
            timeline.push("event");
            emitted.push(event);
          },
        },
        "users.unbanned": {
          id: "probe.unbanned",
          run: (event: unknown) => {
            timeline.push("event");
            emitted.push(event);
          },
        },
      },
    },
  ],
}));

import { DomainError } from "@/shared/utils/error-handling";
import { banUserCommand } from "../ban-user-command";
import { unbanUserCommand } from "../unban-user-command";
import {
  ADMIN_CONTEXT,
  LOCALES,
  MEMBER_CONTEXT,
  FAILURES,
  ORG_ID,
  OWNER_CONTEXT,
  SERVICE_MODE_RESULT,
  SERVICE_MODE_RESULTS,
  SESSION_OF,
  SUPERADMIN_MEMBER_CONTEXT,
  SUPERADMIN_SERVICE_CONTEXT,
  type Locale,
} from "./account-command-fixtures";
import {
  translationCalls,
  translationState,
} from "./users-translations-double";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const NOW = new Date("2026-12-04T10:00:00.000Z");

const NOT_SUSPENDED_USER = {
  id: testId("u1"),
  email: "u1@example.com",
  role: "user",
  banned: false,
  banExpires: null,
};

const SUSPENDED_USER = { ...NOT_SUSPENDED_USER, banned: true };

const BAN_INPUT = {
  userId: testId("u1"),
  reason: "chargeback abuse",
  duration: "7d",
};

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
    ...mockTx.session.deleteMany.mock.calls,
    ...mockPrisma.user.updateMany.mock.calls,
    ...mockPrisma.user.update.mock.calls,
    ...mockPrisma.session.deleteMany.mock.calls,
  ];
}

function expectNothingHappened(failureLabel?: string) {
  expect(writeCalls()).toEqual([]);
  expect(emitted).toEqual([]);
  expect(mockLogger.info.mock.calls.map(([message]) => message)).toEqual(
    failureLabel === undefined ? [] : [failureLabel],
  );
  expect(mockRevalidatePath).not.toHaveBeenCalled();
}

function accountActionLogs(): unknown[][] {
  return mockLogger.info.mock.calls.filter(
    ([message]) => message === "[USERS] account action",
  );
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
  emitted.length = 0;
  timeline.length = 0;
  authOptions.secondaryStorage = undefined;
  translationState.locale = "pl";
  translationState.reject = false;
  translationCalls.length = 0;
  signIn(SESSION_OF.admin, ADMIN_CONTEXT);
  mockPrisma.user.findUnique.mockResolvedValue(NOT_SUSPENDED_USER);
  mockPrisma.$transaction.mockImplementation(
    async (work: (tx: typeof mockTx) => Promise<unknown>) => work(mockTx),
  );
  mockTx.$executeRaw.mockReset();
  mockTx.user.count.mockReset();
  mockTx.$executeRaw.mockImplementation(async () => {
    timeline.push("lock");
    return 0;
  });
  mockTx.user.count.mockResolvedValue(1);
  mockTx.user.updateMany.mockImplementation(async () => {
    timeline.push("update");
    return { count: 1 };
  });
  mockTx.session.deleteMany.mockImplementation(async () => {
    timeline.push("purge");
    return { count: 2 };
  });
  mockPrisma.user.updateMany.mockResolvedValue({ count: 1 });
  mockPrisma.session.deleteMany.mockResolvedValue({ count: 2 });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("users.ban: success", () => {
  it("an admin bans a user for 7 days: result, row write and one session purge in the transaction", async () => {
    const result = await banUserCommand(BAN_INPUT);

    expect(result).toEqual({
      success: true,
      data: { userId: testId("u1"), banExpires: "2026-12-11T10:00:00.000Z" },
    });
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    expect(mockTx.user.updateMany).toHaveBeenCalledTimes(1);
    expect(mockTx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          banned: true,
          banReason: "chargeback abuse",
          banExpires: new Date("2026-12-11T10:00:00.000Z"),
        },
      }),
    );
    expect(mockTx.session.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockTx.session.deleteMany.mock.calls).toEqual([
      [sessionDeleteNaming(testId("u1"))],
    ]);
    expect(mockPrisma.session.deleteMany).not.toHaveBeenCalled();
    expect(mockPrisma.user.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ["1d", "2026-12-05T10:00:00.000Z"],
    ["7d", "2026-12-11T10:00:00.000Z"],
    ["30d", "2027-01-03T10:00:00.000Z"],
  ])(
    "duration %s expires at %s counted from the current time",
    async (duration, expiresAt) => {
      const result = await banUserCommand({ ...BAN_INPUT, duration });

      expect(result).toEqual({
        success: true,
        data: { userId: testId("u1"), banExpires: expiresAt },
      });
      expect(mockTx.user.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ banExpires: new Date(expiresAt) }),
        }),
      );
    },
  );

  it("an indefinite ban has a null expiry in the result, the row and the event", async () => {
    const result = await banUserCommand({
      ...BAN_INPUT,
      duration: "indefinite",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: testId("u1"), banExpires: null },
    });
    expect(mockTx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { banned: true, banReason: "chargeback abuse", banExpires: null },
      }),
    );
    expect(emitted).toEqual([
      expect.objectContaining({
        payload: {
          userId: testId("u1"),
          reason: "chargeback abuse",
          expiresAt: null,
        },
      }),
    ]);
  });

  it("a missing duration defaults to indefinite", async () => {
    const result = await banUserCommand({
      userId: testId("u1"),
      reason: "chargeback abuse",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: testId("u1"), banExpires: null },
    });
  });

  it("the reason is trimmed before it is written and emitted", async () => {
    await banUserCommand({ ...BAN_INPUT, reason: "  spam  " });

    expect(mockTx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ banReason: "spam" }),
      }),
    );
    expect(emitted).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ reason: "spam" }),
      }),
    ]);
  });

  it("emits exactly one user-scoped users.banned with the admin as actor and no organization, after the transaction", async () => {
    await banUserCommand(BAN_INPUT);

    expect(emitted).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.banned",
        scope: "user",
        organizationId: null,
        actorUserId: testId("a1"),
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          userId: testId("u1"),
          reason: "chargeback abuse",
          expiresAt: "2026-12-11T10:00:00.000Z",
        },
      },
    ]);
    expect(timeline).toEqual(["lock", "update", "purge", "event"]);
  });

  it("writes one info log line with ids only: no reason, no email", async () => {
    await banUserCommand(BAN_INPUT);

    expect(accountActionLogs()).toEqual([
      [
        "[USERS] account action",
        {
          action: "users.ban",
          actorUserId: testId("a1"),
          userId: testId("u1"),
        },
      ],
    ]);
    const logged = JSON.stringify(mockLogger.info.mock.calls);
    expect(logged).not.toContain("chargeback abuse");
    expect(logged).not.toContain("u1@example.com");
  });

  it("revalidates the users page once", async () => {
    await banUserCommand(BAN_INPUT);

    expect(mockRevalidatePath).toHaveBeenCalledTimes(1);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/users");
  });

  it("does not touch the translations for a success result", async () => {
    await banUserCommand(BAN_INPUT);

    expect(translationCalls).toEqual([]);
  });

  it("an admin's write excludes superadmin rows, a superadmin's does not", async () => {
    await banUserCommand(BAN_INPUT);
    const adminWhere = JSON.stringify(
      mockTx.user.updateMany.mock.calls[0]?.[0]?.where,
    );

    vi.clearAllMocks();
    signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
    mockPrisma.user.findUnique.mockResolvedValue(NOT_SUSPENDED_USER);
    mockPrisma.$transaction.mockImplementation(
      async (work: (tx: typeof mockTx) => Promise<unknown>) => work(mockTx),
    );
    mockTx.user.updateMany.mockResolvedValue({ count: 1 });
    mockTx.session.deleteMany.mockResolvedValue({ count: 0 });
    await banUserCommand(BAN_INPUT);
    const superadminWhere = JSON.stringify(
      mockTx.user.updateMany.mock.calls[0]?.[0]?.where,
    );

    expect(adminWhere).toContain("superadmin");
    expect(superadminWhere).not.toContain("superadmin");
  });

  it("the compare and set filters on the target id and the not-suspended states at the current time", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);

    await banUserCommand(BAN_INPUT);

    expect(mockTx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: testId("u1"),
          OR: [
            { banned: false },
            { banned: null },
            { banExpires: { lt: new Date("2026-12-04T10:00:00.000Z") } },
          ],
        },
      }),
    );
  });
});

describe("users.ban: state of the target", () => {
  it.each(LOCALES)(
    "refuses a target that is suspended indefinitely under %s",
    async (locale) => {
      translationState.locale = locale;
      mockPrisma.user.findUnique.mockResolvedValue(SUSPENDED_USER);

      const result = await banUserCommand(BAN_INPUT);

      expect(result).toEqual(FAILURES.alreadySuspended[locale]);
      expectNothingHappened();
    },
  );

  it("refuses a target whose ban expires in the future", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...SUSPENDED_USER,
      banExpires: new Date("2026-12-04T10:00:00.001Z"),
    });

    const result = await banUserCommand(BAN_INPUT);

    expect(result).toEqual(FAILURES.alreadySuspended.pl);
  });

  it("refuses a target whose ban expires exactly now", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...SUSPENDED_USER,
      banExpires: new Date("2026-12-04T10:00:00.000Z"),
    });

    const result = await banUserCommand(BAN_INPUT);

    expect(result).toEqual(FAILURES.alreadySuspended.pl);
  });

  it("bans a target whose ban expired a millisecond ago", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...SUSPENDED_USER,
      banExpires: new Date("2026-12-04T09:59:59.999Z"),
    });

    const result = await banUserCommand(BAN_INPUT);

    expect(result).toEqual({
      success: true,
      data: { userId: testId("u1"), banExpires: "2026-12-11T10:00:00.000Z" },
    });
  });

  it("bans a target whose banned flag is null", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...NOT_SUSPENDED_USER,
      banned: null,
    });

    const result = await banUserCommand(BAN_INPUT);

    expect(result.success).toBe(true);
  });

  it("a second call after a successful ban is refused as already suspended, with one event in total", async () => {
    await banUserCommand(BAN_INPUT);
    mockPrisma.user.findUnique.mockResolvedValue(SUSPENDED_USER);

    const second = await banUserCommand(BAN_INPUT);

    expect(second).toEqual(FAILURES.alreadySuspended.pl);
    expect(emitted).toHaveLength(1);
    expect(accountActionLogs()).toHaveLength(1);
  });
});

describe("users.ban: the compare and set loses", () => {
  beforeEach(() => {
    mockTx.user.updateMany.mockResolvedValue({ count: 0 });
  });

  it.each(LOCALES)(
    "answers already suspended under %s, purges nothing, emits nothing, logs nothing",
    async (locale) => {
      translationState.locale = locale;
      mockPrisma.user.findUnique
        .mockResolvedValueOnce(NOT_SUSPENDED_USER)
        .mockResolvedValueOnce(SUSPENDED_USER);

      const result = await banUserCommand(BAN_INPUT);

      expect(result).toEqual(FAILURES.alreadySuspended[locale]);
      expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
      expect(mockPrisma.session.deleteMany).not.toHaveBeenCalled();
      expect(emitted).toEqual([]);
      expect(mockLogger.info).not.toHaveBeenCalled();
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    },
  );

  it("re-reads the target exactly once to choose the message", async () => {
    mockPrisma.user.findUnique
      .mockResolvedValueOnce(NOT_SUSPENDED_USER)
      .mockResolvedValueOnce(SUSPENDED_USER);

    await banUserCommand(BAN_INPUT);

    expect(mockPrisma.user.findUnique).toHaveBeenCalledTimes(2);
  });

  it.each(["superadmin", "user,superadmin"])(
    "a target promoted to %s between the check and the write is refused as a service account",
    async (promotedRole) => {
      mockPrisma.user.findUnique
        .mockResolvedValueOnce(NOT_SUSPENDED_USER)
        .mockResolvedValueOnce({ ...NOT_SUSPENDED_USER, role: promotedRole });

      const result = await banUserCommand(BAN_INPUT);

      expect(result).toEqual(FAILURES.superadminTarget.pl);
      expect(emitted).toEqual([]);
      expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
    },
  );

  it("re-reads the role of the target by id", async () => {
    mockPrisma.user.findUnique
      .mockResolvedValueOnce(NOT_SUSPENDED_USER)
      .mockResolvedValueOnce(SUSPENDED_USER);

    await banUserCommand(BAN_INPUT);

    expect(mockPrisma.user.findUnique).toHaveBeenNthCalledWith(2, {
      where: { id: testId("u1") },
      select: { role: true },
    });
  });

  it("answers already suspended when the re-read finds no user", async () => {
    mockPrisma.user.findUnique
      .mockResolvedValueOnce(NOT_SUSPENDED_USER)
      .mockResolvedValueOnce(null);

    const result = await banUserCommand(BAN_INPUT);

    expect(result).toEqual(FAILURES.alreadySuspended.pl);
  });

  it("answers already suspended when the re-read shows a plain admin", async () => {
    mockPrisma.user.findUnique
      .mockResolvedValueOnce(NOT_SUSPENDED_USER)
      .mockResolvedValueOnce({ role: "admin" });

    const result = await banUserCommand(BAN_INPUT);

    expect(result).toEqual(FAILURES.alreadySuspended.pl);
  });

  it("answers already suspended when a superadmin actor lost the race against another ban of a superadmin", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
    mockPrisma.user.findUnique
      .mockResolvedValueOnce(NOT_SUSPENDED_USER)
      .mockResolvedValueOnce({ role: "superadmin" });

    const result = await banUserCommand(BAN_INPUT);

    expect(result).toEqual(FAILURES.alreadySuspended.pl);
  });

  it.each(LOCALES)(
    "the promotion refusal is translated under %s",
    async (locale) => {
      translationState.locale = locale;
      mockPrisma.user.findUnique
        .mockResolvedValueOnce(NOT_SUSPENDED_USER)
        .mockResolvedValueOnce({ ...NOT_SUSPENDED_USER, role: "superadmin" });

      const result = await banUserCommand(BAN_INPUT);

      expect(result).toEqual(FAILURES.superadminTarget[locale]);
    },
  );
});

describe("users.ban: last active admin", () => {
  const ADMIN_USER = { ...NOT_SUSPENDED_USER, role: "admin" };

  beforeEach(() => {
    mockPrisma.user.findUnique.mockResolvedValue(ADMIN_USER);
  });

  it.each(LOCALES)(
    "refuses with the last admin message under %s and leaves no trace",
    async (locale) => {
      translationState.locale = locale;
      mockTx.user.count.mockResolvedValue(0);

      const result = await banUserCommand(BAN_INPUT);

      expect(result).toEqual(FAILURES.lastAdmin[locale]);
      expect(mockTx.user.updateMany).not.toHaveBeenCalled();
      expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
      expect(emitted).toEqual([]);
      expect(mockLogger.info).not.toHaveBeenCalled();
      expect(mockLogger.error).not.toHaveBeenCalled();
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    },
  );

  it("does not re-read the target to choose a message", async () => {
    mockTx.user.count.mockResolvedValue(0);

    await banUserCommand(BAN_INPUT);

    expect(mockPrisma.user.findUnique).toHaveBeenCalledTimes(1);
  });

  it("bans an admin target when another active admin remains: lock first, then the write, one event", async () => {
    mockTx.user.count.mockResolvedValue(1);

    const result = await banUserCommand(BAN_INPUT);

    expect(result.success).toBe(true);
    expect(timeline).toEqual(["lock", "update", "purge", "event"]);
    expect(emitted).toHaveLength(1);
  });

  it("treats a superadmin target as a global admin for a superadmin actor", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
    mockPrisma.user.findUnique.mockResolvedValue({
      ...NOT_SUSPENDED_USER,
      role: "superadmin",
    });
    mockTx.user.count.mockResolvedValue(0);

    const result = await banUserCommand(BAN_INPUT);

    expect(result).toEqual(FAILURES.lastAdmin.pl);
  });

  it("treats a stored role that contains admin as a global admin", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...NOT_SUSPENDED_USER,
      role: "user,admin",
    });
    mockTx.user.count.mockResolvedValue(0);

    const result = await banUserCommand(BAN_INPUT);

    expect(result).toEqual(FAILURES.lastAdmin.pl);
  });

  it("does not count admins when the target is a plain user, and still takes the lock", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(NOT_SUSPENDED_USER);
    mockTx.user.count.mockResolvedValue(0);

    const result = await banUserCommand(BAN_INPUT);

    expect(result.success).toBe(true);
    expect(mockTx.user.count).not.toHaveBeenCalled();
    expect(mockTx.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it("refuses self before the guard is consulted", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...ADMIN_USER,
      id: testId("a1"),
    });
    const result = await banUserCommand({ ...BAN_INPUT, userId: testId("a1") });

    expect(result).toEqual(FAILURES.self.pl);
    expect(mockTx.$executeRaw).not.toHaveBeenCalled();
    expect(mockTx.user.count).not.toHaveBeenCalled();
  });

  it("a failing count surfaces as the ban failure with nothing written", async () => {
    mockTx.user.count.mockRejectedValue(new Error("count failed"));

    const result = await banUserCommand(BAN_INPUT);

    expect(result).toEqual(FAILURES.banFailed.pl);
    expect(mockTx.user.updateMany).not.toHaveBeenCalled();
    expect(emitted).toEqual([]);
  });
});

describe("users.ban: failures", () => {
  it.each(LOCALES)(
    "a failing transaction answers the ban failure under %s with no event and no info log",
    async (locale) => {
      translationState.locale = locale;
      mockTx.session.deleteMany.mockRejectedValue(new Error("purge failed"));

      const result = await banUserCommand(BAN_INPUT);

      expect(result).toEqual(FAILURES.banFailed[locale]);
      expect(emitted).toEqual([]);
      expect(mockLogger.info).not.toHaveBeenCalled();
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    },
  );

  it.each(LOCALES)(
    "a configured secondary storage fails closed under %s: no write, one error log",
    async (locale) => {
      translationState.locale = locale;
      authOptions.secondaryStorage = { get: vi.fn(), set: vi.fn() };

      const result = await banUserCommand(BAN_INPUT);

      expect(result).toEqual(FAILURES.banFailed[locale]);
      expect(writeCalls()).toEqual([]);
      expect(emitted).toEqual([]);
      expect(mockLogger.error).toHaveBeenCalledTimes(1);
    },
  );

  it("a configured secondary storage logs exactly one error with the message and only the user id", async () => {
    authOptions.secondaryStorage = { get: vi.fn(), set: vi.fn() };

    await banUserCommand(BAN_INPUT);

    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "[USERS] Ban refused: secondary storage keeps sessions",
      { userId: testId("u1") },
    );
    const logged = JSON.stringify(mockLogger.error.mock.calls);
    expect(logged).not.toContain("chargeback abuse");
    expect(logged).not.toContain("u1@example.com");
  });

  it("a rejecting translation lookup still returns the failure with the raw key and logs one error", async () => {
    translationState.reject = true;
    mockPrisma.user.findUnique.mockResolvedValue(SUSPENDED_USER);

    const result = await banUserCommand(BAN_INPUT);

    expect(result).toEqual({
      success: false,
      code: "users.already-suspended",
      error: "users.already-suspended",
    });
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
  });
});

describe("users.unban: success", () => {
  beforeEach(() => {
    mockPrisma.user.findUnique.mockResolvedValue(SUSPENDED_USER);
  });

  it("an admin restores a suspended user: result, row write, sessions untouched", async () => {
    const result = await unbanUserCommand({ userId: testId("u1") });

    expect(result).toEqual({ success: true, data: { userId: testId("u1") } });
    const updates = [
      ...mockTx.user.updateMany.mock.calls,
      ...mockPrisma.user.updateMany.mock.calls,
    ];
    expect(updates).toEqual([
      [
        {
          where: {
            id: testId("u1"),
            banned: true,
            OR: [
              { banExpires: null },
              { banExpires: { gte: new Date("2026-12-04T10:00:00.000Z") } },
            ],
          },
          data: { banned: false, banReason: null, banExpires: null },
        },
      ],
    ]);
    expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
    expect(mockPrisma.session.deleteMany).not.toHaveBeenCalled();
  });

  it("emits exactly one user-scoped users.unbanned with the admin as actor and no organization", async () => {
    await unbanUserCommand({ userId: testId("u1") });

    expect(emitted).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.unbanned",
        scope: "user",
        organizationId: null,
        actorUserId: testId("a1"),
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: testId("u1") },
      },
    ]);
  });

  it("writes one info log line with ids only", async () => {
    await unbanUserCommand({ userId: testId("u1") });

    expect(accountActionLogs()).toEqual([
      [
        "[USERS] account action",
        {
          action: "users.unban",
          actorUserId: testId("a1"),
          userId: testId("u1"),
        },
      ],
    ]);
    expect(JSON.stringify(mockLogger.info.mock.calls)).not.toContain(
      "u1@example.com",
    );
  });

  it("revalidates the users page once and does not translate a success", async () => {
    await unbanUserCommand({ userId: testId("u1") });

    expect(mockRevalidatePath).toHaveBeenCalledTimes(1);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/users");
    expect(translationCalls).toEqual([]);
  });

  it("restores a target whose timed ban has not yet expired, including one expiring exactly now", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...SUSPENDED_USER,
      banExpires: new Date("2026-12-04T10:00:00.000Z"),
    });

    const result = await unbanUserCommand({ userId: testId("u1") });

    expect(result).toEqual({ success: true, data: { userId: testId("u1") } });
  });
});

describe("users.unban: state of the target", () => {
  it.each(LOCALES)(
    "refuses a target that is not suspended under %s",
    async (locale) => {
      translationState.locale = locale;
      mockPrisma.user.findUnique.mockResolvedValue(NOT_SUSPENDED_USER);

      const result = await unbanUserCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.notSuspended[locale]);
      expectNothingHappened();
    },
  );

  it("refuses a target whose banned flag is null", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...NOT_SUSPENDED_USER,
      banned: null,
    });

    const result = await unbanUserCommand({ userId: testId("u1") });

    expect(result).toEqual(FAILURES.notSuspended.pl);
    expectNothingHappened();
  });

  it("refuses a target whose ban expired a millisecond ago", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...SUSPENDED_USER,
      banExpires: new Date("2026-12-04T09:59:59.999Z"),
    });

    const result = await unbanUserCommand({ userId: testId("u1") });

    expect(result).toEqual(FAILURES.notSuspended.pl);
    expectNothingHappened();
  });

  it.each(LOCALES)(
    "answers not suspended under %s when the compare and set loses, with no event and no log",
    async (locale) => {
      translationState.locale = locale;
      mockPrisma.user.findUnique.mockResolvedValue(SUSPENDED_USER);
      mockTx.user.updateMany.mockResolvedValue({ count: 0 });
      mockPrisma.user.updateMany.mockResolvedValue({ count: 0 });

      const result = await unbanUserCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.notSuspended[locale]);
      expect(emitted).toEqual([]);
      expect(mockLogger.info).not.toHaveBeenCalled();
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    },
  );

  it("a second call after a successful unban is refused as not suspended, with one event in total", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(SUSPENDED_USER);
    await unbanUserCommand({ userId: testId("u1") });
    mockPrisma.user.findUnique.mockResolvedValue(NOT_SUSPENDED_USER);

    const second = await unbanUserCommand({ userId: testId("u1") });

    expect(second).toEqual(FAILURES.notSuspended.pl);
    expect(emitted).toHaveLength(1);
  });

  it.each(LOCALES)(
    "a failing write answers the unban failure under %s with no event and no info log",
    async (locale) => {
      translationState.locale = locale;
      mockPrisma.user.findUnique.mockResolvedValue(SUSPENDED_USER);
      mockTx.user.updateMany.mockRejectedValue(new Error("db down"));
      mockPrisma.user.updateMany.mockRejectedValue(new Error("db down"));

      const result = await unbanUserCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.unbanFailed[locale]);
      expect(emitted).toEqual([]);
      expect(mockLogger.info).not.toHaveBeenCalled();
    },
  );
});

type CommandCase = {
  name: string;
  run: (input: unknown, confirmation?: unknown) => Promise<unknown>;
  inputFor: (userId: string) => unknown;
  eligible: typeof NOT_SUSPENDED_USER;
  eventName: string;
  failureLabel: string;
};

const COMMANDS: CommandCase[] = [
  {
    name: "users.ban",
    run: (input, confirmation) => banUserCommand(input, confirmation),
    inputFor: (userId) => ({ ...BAN_INPUT, userId }),
    eligible: NOT_SUSPENDED_USER,
    eventName: "users.banned",
    failureLabel: "users.ban-failed",
  },
  {
    name: "users.unban",
    run: (input, confirmation) => unbanUserCommand(input, confirmation),
    inputFor: (userId) => ({ userId }),
    eligible: SUSPENDED_USER,
    eventName: "users.unbanned",
    failureLabel: "users.unban-failed",
  },
];

describe.each(COMMANDS)("$name: shared refusals", (command) => {
  describe.each(LOCALES)("locale %s", (locale: Locale) => {
    beforeEach(() => {
      translationState.locale = locale;
      mockPrisma.user.findUnique.mockResolvedValue(command.eligible);
    });

    it("an admin acting on their own account is refused", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        ...command.eligible,
        id: testId("a1"),
        role: "admin",
      });

      const result = await command.run(command.inputFor(testId("a1")));

      expect(result).toEqual(FAILURES.self[locale]);
      expectNothingHappened();
    });

    it("a superadmin acting on their own account is refused", async () => {
      signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
      mockPrisma.user.findUnique.mockResolvedValue({
        ...command.eligible,
        id: testId("s1"),
        role: "superadmin",
      });

      const result = await command.run(command.inputFor(testId("s1")));

      expect(result).toEqual(FAILURES.self[locale]);
      expectNothingHappened();
    });

    it("an admin acting on a superadmin is refused", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        ...command.eligible,
        id: testId("s2"),
        role: "superadmin",
      });

      const result = await command.run(command.inputFor(testId("s2")));

      expect(result).toEqual(FAILURES.superadminTarget[locale]);
      expectNothingHappened();
    });

    it("an admin acting on an account whose stored role contains superadmin is refused", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        ...command.eligible,
        id: testId("mixed-1"),
        role: "user,superadmin",
      });

      const result = await command.run(command.inputFor(testId("mixed-1")));

      expect(result).toEqual(FAILURES.superadminTarget[locale]);
      expectNothingHappened();
    });

    it("an unknown user id is reported as not found", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      const result = await command.run(command.inputFor(testId("ghost")));

      expect(result).toEqual(FAILURES.userNotFound[locale]);
      expectNothingHappened();
    });

    it("an admin acting on another admin succeeds", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        ...command.eligible,
        id: testId("a2"),
        role: "admin",
      });

      const result = await command.run(command.inputFor(testId("a2")));

      expect(result).toMatchObject({ success: true });
      expect(emitted).toHaveLength(1);
    });

    it("a superadmin acting on an admin succeeds", async () => {
      signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
      mockPrisma.user.findUnique.mockResolvedValue({
        ...command.eligible,
        id: testId("a2"),
        role: "admin",
      });

      const result = await command.run(command.inputFor(testId("a2")));

      expect(result).toMatchObject({ success: true });
    });

    it("a superadmin acting on another superadmin succeeds", async () => {
      signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
      mockPrisma.user.findUnique.mockResolvedValue({
        ...command.eligible,
        id: testId("s2"),
        role: "superadmin",
      });

      const result = await command.run(command.inputFor(testId("s2")));

      expect(result).toMatchObject({ success: true });
    });

    it.each([
      ["a member", SESSION_OF.member, MEMBER_CONTEXT, testId("m1")],
      ["an organization owner", SESSION_OF.owner, OWNER_CONTEXT, testId("o1")],
    ] as const)(
      "%s without a global admin role is denied, with one warning from the admin guard and nothing read or written",
      async (_label, session, context, userId) => {
        signIn(session, context);

        const result = await command.run(command.inputFor(testId("u1")));

        expect(result).toEqual(FAILURES.denied[locale]);
        expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
        expectNothingHappened(command.failureLabel);
        const refusals = mockLogger.warn.mock.calls.filter(
          ([message]) => message === "global admin access refused",
        );
        expect(refusals).toEqual([["global admin access refused", { userId }]]);
      },
    );

    it("a session whose role still says admin but whose context says user is denied", async () => {
      signIn(SESSION_OF.admin, { ...ADMIN_CONTEXT, userRole: "user" });

      const result = await command.run(command.inputFor(testId("u1")));

      expect(result).toEqual(FAILURES.denied[locale]);
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
      expectNothingHappened();
    });

    it("an impersonation session is refused before anything is read", async () => {
      signIn(SESSION_OF.admin, ADMIN_CONTEXT, testId("s1"));

      const result = await command.run(command.inputFor(testId("u1")));

      expect(result).toEqual(FAILURES.impersonating[locale]);
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
      expectNothingHappened(command.failureLabel);
    });

    it("an impersonated session of a non-admin is reported as impersonation, not as denied", async () => {
      signIn(SESSION_OF.admin, MEMBER_CONTEXT, testId("s1"));

      const result = await command.run(command.inputFor(testId("u1")));

      expect(result).toEqual(FAILURES.impersonating[locale]);
    });
  });

  describe("service mode", () => {
    beforeEach(() => {
      signIn(SESSION_OF.superadmin, SUPERADMIN_SERVICE_CONTEXT);
      mockPrisma.user.findUnique.mockResolvedValue(command.eligible);
    });

    it.each(LOCALES)(
      "a superadmin without membership and without confirmation gets the core text unchanged under %s, and nothing is read",
      async (locale) => {
        translationState.locale = locale;

        const result = await command.run(command.inputFor(testId("u1")));

        expect(result).toEqual(SERVICE_MODE_RESULTS[locale]);
        expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
        expectNothingHappened(command.failureLabel);
      },
    );

    it("a confirmation for the active organization succeeds and the event carries neither the organization nor the service mode", async () => {
      const result = await command.run(command.inputFor(testId("u1")), {
        serviceModeConfirmed: true,
        organizationId: ORG_ID,
      });

      expect(result).toMatchObject({ success: true });
      expect(emitted).toEqual([
        expect.objectContaining({
          name: command.eventName,
          organizationId: null,
          actorUserId: testId("s1"),
          serviceMode: false,
        }),
      ]);
    });

    it.each(LOCALES)(
      "a confirmation for another organization gets the same text under %s",
      async (locale) => {
        translationState.locale = locale;

        const result = await command.run(command.inputFor(testId("u1")), {
          serviceModeConfirmed: true,
          organizationId: testId("org-2"),
        });

        expect(result).toEqual(SERVICE_MODE_RESULTS[locale]);
        expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
        expectNothingHappened(command.failureLabel);
      },
    );

    it("a confirmation that does not say it is confirmed is refused", async () => {
      const result = await command.run(command.inputFor(testId("u1")), {
        serviceModeConfirmed: false,
        organizationId: ORG_ID,
      });

      expect(result).toEqual(SERVICE_MODE_RESULT);
      expectNothingHappened(command.failureLabel);
    });
  });

  it("an admin who is a member of the organization needs no confirmation but a stale one for another organization is refused", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(command.eligible);

    const stale = await command.run(command.inputFor(testId("u1")), {
      serviceModeConfirmed: true,
      organizationId: testId("org-2"),
    });

    expect(stale).toEqual(SERVICE_MODE_RESULT);
    expectNothingHappened(command.failureLabel);
  });

  describe.each(LOCALES)("invalid input under %s", (locale: Locale) => {
    beforeEach(() => {
      translationState.locale = locale;
    });

    it.each([
      ["an empty object", {}],
      ["null", null],
      ["a string", testId("u1")],
      ["an empty user id", { userId: "", reason: "spam" }],
      ["a numeric user id", { userId: 1, reason: "spam" }],
    ])("%s is reported as invalid data", async (_label, input) => {
      const result = await command.run(input);

      expect(result).toEqual(FAILURES.invalidInput[locale]);
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
      expectNothingHappened();
    });
  });

  describe("a before hook", () => {
    it.each(LOCALES)(
      "that throws a DomainError keeps its own text under %s and nothing is written",
      async (locale) => {
        translationState.locale = locale;
        hookStore.entries.push({
          module: "users",
          command: command.name,
          hook: {
            id: "users.billing-guard",
            before: () => {
              throw new DomainError("Konto rozliczeniowe");
            },
          },
        });
        mockPrisma.user.findUnique.mockResolvedValue(command.eligible);

        const result = await command.run(command.inputFor(testId("u1")));

        expect(result).toEqual({
          success: false,
          error: "Konto rozliczeniowe",
        });
        expectNothingHappened(command.failureLabel);
      },
    );
  });
});

describe("users.ban: invalid input", () => {
  it.each(LOCALES)(
    "a missing reason is reported as reason required under %s",
    async (locale) => {
      translationState.locale = locale;

      const result = await banUserCommand({ userId: testId("u1"), reason: "" });

      expect(result).toEqual(FAILURES.reasonRequired[locale]);
      expectNothingHappened();
    },
  );

  it("a whitespace-only reason is reported as reason required", async () => {
    const result = await banUserCommand({
      userId: testId("u1"),
      reason: "   ",
    });

    expect(result).toEqual(FAILURES.reasonRequired.pl);
  });

  it.each(LOCALES)(
    "a 501 character reason is reported as too long under %s",
    async (locale) => {
      translationState.locale = locale;

      const result = await banUserCommand({
        userId: testId("u1"),
        reason: "x".repeat(501),
      });

      expect(result).toEqual(FAILURES.reasonTooLong[locale]);
      expectNothingHappened();
    },
  );

  it("a 500 character reason is accepted", async () => {
    const result = await banUserCommand({
      userId: testId("u1"),
      reason: "x".repeat(500),
    });

    expect(result.success).toBe(true);
  });

  it.each(["2d", "", 7, null])(
    "duration %j is reported as invalid data",
    async (duration) => {
      const result = await banUserCommand({ ...BAN_INPUT, duration });

      expect(result).toEqual(FAILURES.invalidInput.pl);
      expectNothingHappened();
    },
  );

  it("a before hook that returns an invalid reason fails with the ban failure key translated", async () => {
    translationState.locale = "en";
    hookStore.entries.push({
      module: "users",
      command: "users.ban",
      hook: {
        id: "users.bad-hook",
        before: (input) => ({ ...input, reason: "" }),
      },
    });

    const result = await banUserCommand(BAN_INPUT);

    expect(result).toEqual(FAILURES.banFailed.en);
    expectNothingHappened();
  });

  it("a before hook that shortens the duration changes the expiry that is written", async () => {
    hookStore.entries.push({
      module: "users",
      command: "users.ban",
      hook: {
        id: "users.short-ban",
        before: (input) => ({ ...input, duration: "1d" }),
      },
    });

    const result = await banUserCommand(BAN_INPUT);

    expect(result).toEqual({
      success: true,
      data: { userId: testId("u1"), banExpires: "2026-12-05T10:00:00.000Z" },
    });
  });
});

describe("users.unban: a before hook", () => {
  it("that throws a DomainError keeps its own text and nothing is written", async () => {
    hookStore.entries.push({
      module: "users",
      command: "users.unban",
      hook: {
        id: "users.billing-guard-unban",
        before: () => {
          throw new DomainError("Konto rozliczeniowe");
        },
      },
    });
    mockPrisma.user.findUnique.mockResolvedValue(SUSPENDED_USER);

    const result = await unbanUserCommand({ userId: testId("u1") });

    expect(result).toEqual({ success: false, error: "Konto rozliczeniowe" });
    expectNothingHappened("users.unban-failed");
  });
});
