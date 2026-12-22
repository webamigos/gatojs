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
  soleOwnerOrganizationCount,
} = vi.hoisted(() => ({
  mockTx: {
    user: { deleteMany: vi.fn(), count: vi.fn() },
    member: { findMany: vi.fn() },
    session: { deleteMany: vi.fn() },
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(async () => [{ id: "locked-user" }]),
  },
  mockPrisma: {
    user: { findUnique: vi.fn(), deleteMany: vi.fn(), delete: vi.fn() },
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
  soleOwnerOrganizationCount: vi.fn(),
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
vi.mock("../last-admin-guard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../last-admin-guard")>()),
  soleOwnerOrganizationCount,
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
        "users.removed": {
          id: "probe.removed",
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
import { removeUserCommand } from "../remove-user-command";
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
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const NOW = new Date("2026-12-08T10:00:00.000Z");

const PLAIN_USER = {
  id: testId("u1"),
  email: "u1@example.com",
  role: "user",
  banned: false,
  banExpires: null,
};

const ADMIN_TARGET = { ...PLAIN_USER, id: testId("a2"), role: "admin" };
const SUPERADMIN_TARGET = {
  ...PLAIN_USER,
  id: testId("s2"),
  role: "superadmin",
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
    ...mockTx.user.deleteMany.mock.calls,
    ...mockTx.session.deleteMany.mock.calls,
    ...mockPrisma.user.deleteMany.mock.calls,
    ...mockPrisma.user.delete.mock.calls,
    ...mockPrisma.session.deleteMany.mock.calls,
  ];
}

function expectNothingHappened(failureLabel?: string) {
  expect(mockRevalidatePath).not.toHaveBeenCalled();
  expect(writeCalls()).toEqual([]);
  expect(emitted).toEqual([]);
  expect(mockLogger.info.mock.calls.map(([message]) => message)).toEqual(
    failureLabel === undefined ? [] : [failureLabel],
  );
}

function accountActionLogs(): unknown[][] {
  return mockLogger.info.mock.calls.filter(
    ([message]) => message === "[USERS] account action",
  );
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
  mockTx.user.count.mockResolvedValue(1);
  mockTx.member.findMany.mockReset();
  mockTx.member.findMany.mockResolvedValue([
    {
      id: testId("m-a"),
      organizationId: testId("org-a"),
      userId: testId("u1"),
      role: "member",
    },
  ]);
  soleOwnerOrganizationCount.mockReset();
  soleOwnerOrganizationCount.mockResolvedValue(0);
  mockTx.session.deleteMany.mockImplementation(async () => {
    timeline.push("purge");
    return { count: 2 };
  });
  mockTx.user.deleteMany.mockImplementation(async () => {
    timeline.push("delete");
    return { count: 1 };
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("users.remove: success", () => {
  it("an admin removes a plain user: the result carries only the user id", async () => {
    const result = await removeUserCommand({ userId: testId("u1") });

    expect(result).toEqual({ success: true, data: { userId: testId("u1") } });
    expect(mockTx.user.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockTx.user.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: testId("u1"), role: "user" }),
      }),
    );
  });

  it("emits exactly one users.removed with the user id only, after the transaction and with the admin as origin", async () => {
    await removeUserCommand({ userId: testId("u1") });

    expect(emitted).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.removed",
        scope: "user",
        organizationId: null,
        actorUserId: testId("a1"),
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: testId("u1") },
      },
    ]);
    expect(timeline.at(-1)).toBe("event");
    expect(timeline.indexOf("purge")).toBeLessThan(timeline.indexOf("delete"));
    expect(timeline.indexOf("delete")).toBeLessThan(timeline.indexOf("event"));
  });

  it("writes one info log line with ids only: no email", async () => {
    await removeUserCommand({ userId: testId("u1") });

    expect(accountActionLogs()).toEqual([
      [
        "[USERS] account action",
        {
          action: "users.remove",
          actorUserId: testId("a1"),
          userId: testId("u1"),
        },
      ],
    ]);
    expect(JSON.stringify(mockLogger.info.mock.calls)).not.toContain(
      "u1@example.com",
    );
    expect(JSON.stringify(emitted)).not.toContain("u1@example.com");
  });

  it("does not touch the translations for a success result", async () => {
    await removeUserCommand({ userId: testId("u1") });

    expect(translationCalls).toEqual([]);
  });

  it("a plain user target is removed even when no other admin counts: the guard concerns admin targets only", async () => {
    mockTx.user.count.mockResolvedValue(0);

    const result = await removeUserCommand({ userId: testId("u1") });

    expect(result.success).toBe(true);
  });

  it("an admin target is removed when another active admin remains", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(ADMIN_TARGET);
    mockTx.user.count.mockResolvedValue(1);

    const result = await removeUserCommand({ userId: testId("a2") });

    expect(result).toEqual({ success: true, data: { userId: testId("a2") } });
    expect(emitted).toHaveLength(1);
  });

  it("a superadmin removes an admin who is the only other active admin", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
    mockPrisma.user.findUnique.mockResolvedValue(ADMIN_TARGET);
    mockTx.user.count.mockResolvedValue(1);

    const result = await removeUserCommand({ userId: testId("a2") });

    expect(result).toEqual({ success: true, data: { userId: testId("a2") } });
  });

  it("a superadmin removes another superadmin while a third active admin exists", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
    mockPrisma.user.findUnique.mockResolvedValue(SUPERADMIN_TARGET);
    mockTx.user.count.mockResolvedValue(1);

    const result = await removeUserCommand({ userId: testId("s2") });

    expect(result).toEqual({ success: true, data: { userId: testId("s2") } });
    expect(mockTx.user.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: testId("s2"),
          role: "superadmin",
        }),
      }),
    );
  });

  it("a second call after a successful removal finds nobody and emits nothing more", async () => {
    await removeUserCommand({ userId: testId("u1") });
    mockPrisma.user.findUnique.mockResolvedValue(null);

    const second = await removeUserCommand({ userId: testId("u1") });

    expect(second).toEqual(FAILURES.userNotFound.pl);
    expect(emitted).toHaveLength(1);
  });
});

describe("users.remove: who may delete which role", () => {
  it("an admin actor's delete excludes superadmin rows", async () => {
    await removeUserCommand({ userId: testId("u1") });

    expect(mockTx.user.deleteMany.mock.calls[0]?.[0]?.where).toMatchObject({
      NOT: { role: { contains: "superadmin" } },
    });
  });

  it("a superadmin actor removing another superadmin deletes without the exclusion and succeeds", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
    mockPrisma.user.findUnique.mockResolvedValue(SUPERADMIN_TARGET);

    const result = await removeUserCommand({ userId: testId("s2") });

    expect(result).toEqual({ success: true, data: { userId: testId("s2") } });
    expect(mockTx.user.deleteMany).toHaveBeenCalledWith({
      where: { id: testId("s2"), role: "superadmin" },
    });
  });

  it("an admin actor removing a superadmin is refused and nothing is deleted", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(SUPERADMIN_TARGET);

    const result = await removeUserCommand({ userId: testId("s2") });

    expect(result).toEqual(FAILURES.superadminTarget.pl);
    expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
  });
});

describe("users.remove: revalidation and logs", () => {
  it("revalidates the users page exactly once on success", async () => {
    await removeUserCommand({ userId: testId("u1") });

    expect(mockRevalidatePath).toHaveBeenCalledTimes(1);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/users");
  });

  it.each([
    [
      "a refusal as last owner",
      () => soleOwnerOrganizationCount.mockResolvedValue(1),
    ],
    [
      "a lost write",
      () => mockTx.user.deleteMany.mockResolvedValue({ count: 0 }),
    ],
  ])("does not revalidate after %s", async (_label, arrange) => {
    arrange();

    await removeUserCommand({ userId: testId("u1") });

    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it("a configured secondary storage logs exactly one error with the exact message and only the user id", async () => {
    authOptions.secondaryStorage = { get: vi.fn(), set: vi.fn() };

    await removeUserCommand({ userId: testId("u1") });

    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "[USERS] Remove refused: secondary storage keeps sessions",
      { userId: testId("u1") },
    );
  });
});

describe("users.remove: last active admin", () => {
  beforeEach(() => {
    mockPrisma.user.findUnique.mockResolvedValue(ADMIN_TARGET);
    mockTx.user.count.mockResolvedValue(0);
  });

  it.each(LOCALES)(
    "refuses to remove the last active admin with the widened last admin message under %s and changes nothing",
    async (locale) => {
      translationState.locale = locale;

      const result = await removeUserCommand({ userId: testId("a2") });

      expect(result).toEqual(FAILURES.lastAdmin[locale]);
      expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
      expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
      expect(emitted).toEqual([]);
      expect(mockLogger.info).not.toHaveBeenCalled();
    },
  );

  it("the last admin refusal wins when the same user is also the only owner of an organization", async () => {
    soleOwnerOrganizationCount.mockResolvedValue(1);

    const result = await removeUserCommand({ userId: testId("a2") });

    expect(result).toEqual(FAILURES.lastAdmin.pl);
  });

  it("a superadmin target with nobody else left is refused for a superadmin actor", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
    mockPrisma.user.findUnique.mockResolvedValue(SUPERADMIN_TARGET);

    const result = await removeUserCommand({ userId: testId("s2") });

    expect(result).toEqual(FAILURES.lastAdmin.pl);
    expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
  });
});

describe("users.remove: last owner", () => {
  beforeEach(() => {
    soleOwnerOrganizationCount.mockResolvedValue(1);
  });

  it.each(LOCALES)(
    "refuses to remove the only owner of an organization with the last owner message under %s and changes nothing",
    async (locale) => {
      translationState.locale = locale;

      const result = await removeUserCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.lastOwner[locale]);
      expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
      expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
      expect(emitted).toEqual([]);
      expect(mockLogger.info).not.toHaveBeenCalled();
    },
  );

  it("removing succeeds when the user is not the sole owner of any organization", async () => {
    soleOwnerOrganizationCount.mockResolvedValue(0);

    const result = await removeUserCommand({ userId: testId("u1") });

    expect(result.success).toBe(true);
  });
});

describe("users.remove: compare and set", () => {
  it.each(LOCALES)(
    "a target that vanished or changed between the read and the write is the remove failure under %s with no event and no log",
    async (locale) => {
      translationState.locale = locale;
      mockTx.user.deleteMany.mockResolvedValue({ count: 0 });

      const result = await removeUserCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.removeFailed[locale]);
      expect(emitted).toEqual([]);
      expect(mockLogger.info).not.toHaveBeenCalled();
    },
  );

  it("the delete filters on the role that was read", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...PLAIN_USER,
      id: testId("t1"),
      role: "admin",
    });

    await removeUserCommand({ userId: testId("t1") });

    expect(mockTx.user.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: testId("t1"), role: "admin" }),
      }),
    );
  });
});

describe("users.remove: failures", () => {
  it.each(LOCALES)(
    "the stored role vanishing after the target was resolved is the remove failure under %s with nothing deleted",
    async (locale) => {
      translationState.locale = locale;
      mockPrisma.user.findUnique
        .mockResolvedValueOnce(PLAIN_USER)
        .mockResolvedValueOnce(null);

      const result = await removeUserCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.removeFailed[locale]);
      expect(result).toMatchObject({ code: "users.remove-failed" });
      expect(writeCalls()).toEqual([]);
      expect(emitted).toEqual([]);
    },
  );

  it.each(LOCALES)(
    "a failing transaction answers the remove failure under %s with no event and no info log",
    async (locale) => {
      translationState.locale = locale;
      mockTx.user.deleteMany.mockRejectedValue(new Error("db down"));

      const result = await removeUserCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.removeFailed[locale]);
      expect(emitted).toEqual([]);
      expect(mockLogger.info).not.toHaveBeenCalled();
    },
  );

  it("a failing session purge answers the remove failure with no event", async () => {
    mockTx.session.deleteMany.mockRejectedValue(new Error("purge failed"));

    const result = await removeUserCommand({ userId: testId("u1") });

    expect(result).toEqual(FAILURES.removeFailed.pl);
    expect(emitted).toEqual([]);
  });

  it("a failing lock for an admin target answers the remove failure with nothing deleted", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(ADMIN_TARGET);
    mockTx.$executeRaw.mockRejectedValue(new Error("lock failed"));

    const result = await removeUserCommand({ userId: testId("a2") });

    expect(result).toEqual(FAILURES.removeFailed.pl);
    expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
    expect(emitted).toEqual([]);
  });

  it.each(LOCALES)(
    "a configured secondary storage fails closed under %s: no write, no event, one error log",
    async (locale) => {
      translationState.locale = locale;
      authOptions.secondaryStorage = { get: vi.fn(), set: vi.fn() };

      const result = await removeUserCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.removeFailed[locale]);
      expect(writeCalls()).toEqual([]);
      expect(emitted).toEqual([]);
      expect(mockLogger.error).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(mockLogger.error.mock.calls)).not.toContain(
        "u1@example.com",
      );
    },
  );
});

describe("users.remove: access and refusals", () => {
  describe.each(LOCALES)("locale %s", (locale) => {
    beforeEach(() => {
      translationState.locale = locale;
    });

    it("an admin removing their own account is refused", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        ...ADMIN_TARGET,
        id: testId("a1"),
      });

      const result = await removeUserCommand({ userId: testId("a1") });

      expect(result).toEqual(FAILURES.self[locale]);
      expectNothingHappened();
    });

    it("a superadmin removing their own account is refused", async () => {
      signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
      mockPrisma.user.findUnique.mockResolvedValue({
        ...SUPERADMIN_TARGET,
        id: testId("s1"),
      });

      const result = await removeUserCommand({ userId: testId("s1") });

      expect(result).toEqual(FAILURES.self[locale]);
      expectNothingHappened();
    });

    it("an admin removing a superadmin is refused", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(SUPERADMIN_TARGET);

      const result = await removeUserCommand({ userId: testId("s2") });

      expect(result).toEqual(FAILURES.superadminTarget[locale]);
      expectNothingHappened();
    });

    it("an unknown user id is reported as not found", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      const result = await removeUserCommand({ userId: testId("ghost") });

      expect(result).toEqual(FAILURES.userNotFound[locale]);
      expectNothingHappened();
    });

    it.each([
      ["a member", SESSION_OF.member, MEMBER_CONTEXT],
      ["an organization owner", SESSION_OF.owner, OWNER_CONTEXT],
    ] as const)(
      "%s without a global admin role is denied and nothing is read or written",
      async (_label, session, context) => {
        signIn(session, context);

        const result = await removeUserCommand({ userId: testId("u1") });

        expect(result).toEqual(FAILURES.denied[locale]);
        expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
        expectNothingHappened("users.remove-failed");
      },
    );

    it("an impersonation session is refused before anything is read", async () => {
      signIn(SESSION_OF.admin, ADMIN_CONTEXT, testId("s1"));

      const result = await removeUserCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.impersonating[locale]);
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
      expectNothingHappened("users.remove-failed");
    });
  });

  it("no session at all fails and nothing is read or written", async () => {
    mockGetSession.mockResolvedValue(null);
    mockGetOrgContext.mockRejectedValue(new Error("NEXT_REDIRECT"));

    const result = await removeUserCommand({ userId: testId("u1") });

    expect(result.success).toBe(false);
    expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
    expectNothingHappened();
  });

  describe("service mode", () => {
    beforeEach(() => {
      signIn(SESSION_OF.superadmin, SUPERADMIN_SERVICE_CONTEXT);
    });

    it.each(LOCALES)(
      "a superadmin without membership and without confirmation gets the core text under %s, and nothing is read",
      async (locale) => {
        translationState.locale = locale;

        const result = await removeUserCommand({ userId: testId("u1") });

        expect(result).toEqual(SERVICE_MODE_RESULTS[locale]);
        expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
        expectNothingHappened("users.remove-failed");
      },
    );

    it("a confirmation for the active organization succeeds", async () => {
      const result = await removeUserCommand(
        { userId: testId("u1") },
        { serviceModeConfirmed: true, organizationId: ORG_ID },
      );

      expect(result).toEqual({ success: true, data: { userId: testId("u1") } });
      expect(emitted).toEqual([
        expect.objectContaining({ organizationId: null, serviceMode: false }),
      ]);
    });

    it("a confirmation for another organization is refused", async () => {
      const result = await removeUserCommand(
        { userId: testId("u1") },
        { serviceModeConfirmed: true, organizationId: testId("org-2") },
      );

      expect(result).toEqual(SERVICE_MODE_RESULT);
      expectNothingHappened("users.remove-failed");
    });

    it("a confirmation that does not say it is confirmed is refused", async () => {
      const result = await removeUserCommand(
        { userId: testId("u1") },
        { serviceModeConfirmed: false, organizationId: ORG_ID },
      );

      expect(result).toEqual(SERVICE_MODE_RESULT);
      expectNothingHappened("users.remove-failed");
    });
  });

  it("an admin who is a member needs no confirmation, but a stale one for another organization is refused", async () => {
    const result = await removeUserCommand(
      { userId: testId("u1") },
      { serviceModeConfirmed: true, organizationId: testId("org-2") },
    );

    expect(result).toEqual(SERVICE_MODE_RESULT);
    expectNothingHappened("users.remove-failed");
  });
});

describe("users.remove: invalid input", () => {
  it.each(LOCALES)(
    "is reported as invalid data under %s and nothing is read or written",
    async (locale) => {
      translationState.locale = locale;
      const invalidInputs: unknown[] = [
        {},
        null,
        testId("u1"),
        { userId: "" },
        { userId: 1 },
        { userId: null },
        { userId: [testId("u1")] },
      ];

      for (const input of invalidInputs) {
        const result = await removeUserCommand(input);

        expect(result).toEqual(FAILURES.invalidInput[locale]);
      }
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
      expectNothingHappened();
    },
  );
});

describe("users.remove: a before hook", () => {
  it.each(LOCALES)(
    "that throws a DomainError is surfaced under %s and nothing is written",
    async (locale) => {
      translationState.locale = locale;
      hookStore.entries.push({
        module: "users",
        command: "users.remove",
        hook: {
          id: "users.removal-guard",
          before: () => {
            throw new DomainError("Usuwanie zablokowane");
          },
        },
      });

      const result = await removeUserCommand({ userId: testId("u1") });

      expect(result).toEqual({ success: false, error: "Usuwanie zablokowane" });
      expectNothingHappened("users.remove-failed");
    },
  );
});
