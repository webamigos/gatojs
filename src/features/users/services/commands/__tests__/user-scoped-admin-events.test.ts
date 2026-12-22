// @vitest-environment node
import { testId } from "@/test/ids";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockPrisma,
  mockTx,
  mockGetSession,
  mockGetOrgContext,
  mockLogger,
  mockSendMail,
  soleOwnerOrganizationCount,
  enqueue,
  failing,
  authOptions,
  emitted,
  audited,
  timeline,
} = vi.hoisted(() => {
  const mockTx = {
    user: { updateMany: vi.fn(), deleteMany: vi.fn(), count: vi.fn() },
    member: { findMany: vi.fn() },
    session: { deleteMany: vi.fn() },
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(async () => [{ id: "locked-user" }]),
  };
  return {
    mockTx,
    mockPrisma: {
      user: { findUnique: vi.fn(), updateMany: vi.fn() },
      session: { deleteMany: vi.fn() },
      $transaction: vi.fn(),
    },
    mockGetSession: vi.fn(),
    mockGetOrgContext: vi.fn(),
    mockLogger: {
      warn: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    },
    mockSendMail: vi.fn(),
    soleOwnerOrganizationCount: vi.fn(),
    enqueue: vi.fn(),
    failing: { sink: false, subscriber: false },
    authOptions: { secondaryStorage: undefined as unknown },
    emitted: [] as unknown[],
    audited: [] as unknown[],
    timeline: [] as string[],
  };
});

vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession }, options: authOptions },
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/auth/password-reset-url", () => ({
  createPasswordResetUrl: async () => "http://localhost:3000/reset",
}));
vi.mock("@/shared/lib/mail", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/mail")>()),
  sendEmail: () => mockSendMail(),
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("./users-translations-double")).nextIntlServerDouble,
);
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(({ href }: { href: string }) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${href};307;`,
    });
  }),
}));
vi.mock("../last-admin-guard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../last-admin-guard")>()),
  soleOwnerOrganizationCount,
}));
vi.mock("@/server-registry.generated", async () => {
  const { z } = await import("zod");
  const subscribersOf = (event: string) => [
    {
      id: `probe.plain-${event}`,
      run: (delivered: unknown) => {
        timeline.push("plain");
        emitted.push(delivered);
        if (failing.subscriber) {
          throw new Error("subscriber failed");
        }
      },
    },
    {
      id: `probe.queued-${event}`,
      queued: {
        job: "probe.record",
        payload: (delivered: { payload: { userId: string } }) => ({
          subject: delivered.payload.userId,
        }),
      },
    },
  ];
  return {
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    gatoConfig: {},
    auditSinks: [
      async (entry: unknown) => {
        timeline.push("audit");
        audited.push(entry);
        if (failing.sink) {
          throw new Error("sink failed");
        }
      },
    ],
    moduleCommandHooks: [],
    moduleSchedules: [],
    moduleEvents: [],
    moduleJobs: [
      {
        module: "probe",
        value: {
          "probe.record": {
            scope: "system",
            payload: z.object({ subject: z.string() }),
            run: () => undefined,
          },
        },
      },
    ],
    jobRuntimes: [{ enqueue }],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "users.banned": subscribersOf("users.banned"),
          "users.unbanned": subscribersOf("users.unbanned"),
          "users.removed": subscribersOf("users.removed"),
          "users.sessions-revoked": subscribersOf("users.sessions-revoked"),
          "users.password-reset-sent": subscribersOf(
            "users.password-reset-sent",
          ),
          "users.role-changed": subscribersOf("users.role-changed"),
        },
      },
    ],
  };
});

import { banUserCommand } from "../ban-user-command";
import { removeUserCommand } from "../remove-user-command";
import { revokeUserSessionsCommand } from "../revoke-user-sessions-command";
import { sendPasswordResetCommand } from "../send-password-reset-command";
import { setUserRoleCommand } from "../set-user-role-command";
import { unbanUserCommand } from "../unban-user-command";
import {
  ADMIN_CONTEXT,
  MEMBER_CONTEXT,
  SESSION_OF,
  SUPERADMIN_MEMBER_CONTEXT,
  SUPERADMIN_SERVICE_CONTEXT,
} from "./account-command-fixtures";
import { translationState } from "./users-translations-double";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const ORG = testId("org-1");
const ADMIN = testId("a1");
const SUPERADMIN = testId("s1");
const TARGET = testId("u2");

const PLAIN_USER = {
  id: TARGET,
  email: "u2@example.com",
  role: "user",
  banned: false,
  banExpires: null,
};

const CONFIRMATION = { serviceModeConfirmed: true, organizationId: ORG };

interface CommandCase {
  command: string;
  run: (confirmation?: unknown) => Promise<{ success: boolean }>;
  stored: Record<string, unknown>;
  event: string;
  payload: Record<string, unknown>;
}

interface WritingCase extends CommandCase {
  write: string;
  failureCode: string;
}

interface AuditedCase extends CommandCase {
  audit: Record<string, unknown>;
}

const BAN = {
  command: "users.ban",
  run: (confirmation?: unknown) =>
    banUserCommand(
      { userId: TARGET, reason: "Spam", duration: "indefinite" },
      confirmation,
    ),
  stored: PLAIN_USER,
  event: "users.banned",
  payload: { userId: TARGET, reason: "Spam", expiresAt: null },
  write: "update user",
  failureCode: "users.ban-failed",
  audit: {
    action: "user.suspended",
    entityType: "user",
    entityId: TARGET,
    newData: { reason: "Spam", expiresAt: null },
  },
};

const UNBAN = {
  command: "users.unban",
  run: (confirmation?: unknown) =>
    unbanUserCommand({ userId: TARGET }, confirmation),
  stored: { ...PLAIN_USER, banned: true },
  event: "users.unbanned",
  payload: { userId: TARGET },
  write: "update user",
  failureCode: "users.unban-failed",
  audit: { action: "user.unsuspended", entityType: "user", entityId: TARGET },
};

const REMOVE = {
  command: "users.remove",
  run: (confirmation?: unknown) =>
    removeUserCommand({ userId: TARGET }, confirmation),
  stored: PLAIN_USER,
  event: "users.removed",
  payload: { userId: TARGET },
  write: "delete user",
  failureCode: "users.remove-failed",
  audit: { action: "user.removed", entityType: "user", entityId: TARGET },
};

const REVOKE = {
  command: "users.revoke-sessions",
  run: (confirmation?: unknown) =>
    revokeUserSessionsCommand({ userId: TARGET }, confirmation),
  stored: PLAIN_USER,
  event: "users.sessions-revoked",
  payload: { userId: TARGET },
  write: "delete sessions",
  failureCode: "users.revoke-failed",
  audit: {
    action: "user.sessions_revoked",
    entityType: "user",
    entityId: TARGET,
  },
};

const RESET = {
  command: "users.send-password-reset",
  run: (confirmation?: unknown) =>
    sendPasswordResetCommand({ userId: TARGET }, confirmation),
  stored: PLAIN_USER,
  event: "users.password-reset-sent",
  payload: { userId: TARGET },
  audit: {
    action: "user.password_reset_sent",
    entityType: "user",
    entityId: TARGET,
  },
};

const SET_ROLE = {
  command: "users.set-role",
  run: (confirmation?: unknown) =>
    setUserRoleCommand({ userId: TARGET, role: "admin" }, confirmation),
  stored: PLAIN_USER,
  event: "users.role-changed",
  payload: { userId: TARGET, previousRole: "user", role: "admin" },
  write: "update user",
  failureCode: "users.set-role-failed",
};

const ALL: CommandCase[] = [BAN, UNBAN, REMOVE, REVOKE, RESET, SET_ROLE];
const WRITING: WritingCase[] = [BAN, UNBAN, REMOVE, REVOKE, SET_ROLE];
const AUDITED: AuditedCase[] = [BAN, UNBAN, REMOVE, REVOKE, RESET];

function signIn(
  session: (typeof SESSION_OF)[keyof typeof SESSION_OF],
  context: Record<string, unknown>,
) {
  mockGetSession.mockResolvedValue(session);
  mockGetOrgContext.mockResolvedValue(context);
}

function timelineOf(write: string): string[] {
  return timeline.filter((step) =>
    ["begin", write, "enqueue", "commit", "plain"].includes(step),
  );
}

function expectNoTrace() {
  expect(emitted).toEqual([]);
  expect(enqueue).not.toHaveBeenCalled();
  expect(audited).toEqual([]);
}

beforeEach(() => {
  vi.clearAllMocks();
  emitted.length = 0;
  audited.length = 0;
  timeline.length = 0;
  failing.sink = false;
  failing.subscriber = false;
  authOptions.secondaryStorage = undefined;
  translationState.locale = "en";
  translationState.reject = false;
  signIn(SESSION_OF.admin, ADMIN_CONTEXT);
  mockPrisma.user.findUnique.mockResolvedValue(PLAIN_USER);
  mockPrisma.$transaction.mockImplementation(
    async (work: (tx: typeof mockTx) => Promise<unknown>) => {
      timeline.push("begin");
      const result = await work(mockTx);
      timeline.push("commit");
      return result;
    },
  );
  const written = (step: string, count: number) => async () => {
    timeline.push(step);
    return { count };
  };
  mockTx.$executeRaw.mockResolvedValue(0);
  mockTx.user.count.mockResolvedValue(1);
  mockTx.member.findMany.mockResolvedValue([]);
  mockTx.user.updateMany.mockImplementation(written("update user", 1));
  mockTx.user.deleteMany.mockImplementation(written("delete user", 1));
  mockTx.session.deleteMany.mockImplementation(written("delete sessions", 2));
  mockPrisma.user.updateMany.mockImplementation(written("update user", 1));
  mockPrisma.session.deleteMany.mockImplementation(
    written("delete sessions", 2),
  );
  soleOwnerOrganizationCount.mockResolvedValue(0);
  mockSendMail.mockResolvedValue({ ok: true, queued: false, id: null });
  enqueue.mockReset();
  enqueue.mockImplementation(async () => {
    timeline.push("enqueue");
    return { outboxId: "outbox-1", duplicate: false };
  });
});

describe.each(ALL)("$command: the user-scoped event", (testCase) => {
  it("is delivered once with the admin as actor and without the organization", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(testCase.stored);

    const result = await testCase.run();

    expect(result.success).toBe(true);
    expect(emitted).toStrictEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: testCase.event,
        scope: "user",
        organizationId: null,
        actorUserId: ADMIN,
        serviceMode: false,
        impersonatedBy: null,
        payload: testCase.payload,
      },
    ]);
  });

  it("carries neither the entered organization nor the service mode of a superadmin", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_SERVICE_CONTEXT);
    mockPrisma.user.findUnique.mockResolvedValue(testCase.stored);

    const result = await testCase.run(CONFIRMATION);

    expect(result.success).toBe(true);
    expect(emitted).toStrictEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: testCase.event,
        scope: "user",
        organizationId: null,
        actorUserId: SUPERADMIN,
        serviceMode: false,
        impersonatedBy: null,
        payload: testCase.payload,
      },
    ]);
  });
});

describe.each(AUDITED)("$command: the organization audit entry", (testCase) => {
  beforeEach(() => {
    mockPrisma.user.findUnique.mockResolvedValue(testCase.stored);
  });

  it("is written once, in the active organization of the admin", async () => {
    const result = await testCase.run();

    expect(result.success).toBe(true);
    expect(audited).toEqual([
      {
        organizationId: ORG,
        actorUserId: ADMIN,
        serviceMode: false,
        impersonatedBy: null,
        ...testCase.audit,
      },
    ]);
  });

  it("is marked as service mode for a superadmin who entered the organization", async () => {
    signIn(SESSION_OF.superadmin, SUPERADMIN_SERVICE_CONTEXT);

    const result = await testCase.run(CONFIRMATION);

    expect(result.success).toBe(true);
    expect(audited).toEqual([
      {
        organizationId: ORG,
        actorUserId: SUPERADMIN,
        serviceMode: true,
        impersonatedBy: null,
        ...testCase.audit,
      },
    ]);
  });

  it("does not contain the email address of the target", async () => {
    await testCase.run();

    expect(audited).toHaveLength(1);
    expect(JSON.stringify(audited)).not.toContain("u2@example.com");
  });

  it("a failing sink is logged and neither the result nor the event changes", async () => {
    failing.sink = true;

    const result = await testCase.run();

    expect(result.success).toBe(true);
    expect(emitted).toHaveLength(1);
    expect(mockLogger.error).toHaveBeenCalledWith("trackAudit failed", {
      action: testCase.audit.action,
      organizationId: ORG,
      error: new Error("sink failed"),
    });
  });

  it("is written even when a subscriber of the event throws", async () => {
    failing.subscriber = true;

    const result = await testCase.run();

    expect(result.success).toBe(true);
    expect(audited).toHaveLength(1);
  });
});

describe.each(WRITING)(
  "$command: a queued subscriber of the event",
  (testCase) => {
    beforeEach(() => {
      mockPrisma.user.findUnique.mockResolvedValue(testCase.stored);
    });

    it("is enqueued in the transaction of the write, the plain one runs after the commit", async () => {
      const result = await testCase.run();

      expect(result.success).toBe(true);
      expect(timelineOf(testCase.write)).toEqual([
        "begin",
        testCase.write,
        "enqueue",
        "commit",
        "plain",
      ]);
      expect(enqueue).toHaveBeenCalledTimes(1);
      expect(enqueue.mock.calls[0]?.[0]).toMatchObject({
        organizationId: null,
        envelope: { payload: { subject: TARGET } },
      });
      expect(enqueue.mock.calls[0]?.[1]?.tx).toBe(mockTx);
    });

    it("that cannot be enqueued fails the command before the commit, with no event and no audit entry", async () => {
      enqueue.mockRejectedValue(new Error("insert failed"));

      const result = await testCase.run();

      expect(result).toMatchObject({
        success: false,
        code: testCase.failureCode,
      });
      expect(timelineOf(testCase.write)).toEqual(["begin", testCase.write]);
      expect(emitted).toEqual([]);
      expect(audited).toEqual([]);
    });
  },
);

describe.each([BAN, UNBAN, REMOVE, REVOKE])(
  "$command: the order of the audit entry",
  (testCase) => {
    it("is written after the commit of the write", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(testCase.stored);

      await testCase.run();

      expect(
        timeline.filter((step) =>
          [testCase.write, "commit", "audit"].includes(step),
        ),
      ).toEqual([testCase.write, "commit", "audit"]);
    });
  },
);

describe("users.send-password-reset: no write of its own", () => {
  it("enqueues the queued subscriber without a transaction", async () => {
    const result = await RESET.run();

    expect(result.success).toBe(true);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue.mock.calls[0]?.[0]).toMatchObject({ organizationId: null });
    expect(enqueue.mock.calls[0]?.[1]?.tx).toBeUndefined();
  });

  it("a mail that was not delivered leaves no event and no audit entry", async () => {
    mockSendMail.mockResolvedValue({ ok: false, code: "MAIL_FAILED" });

    const result = await RESET.run();

    expect(result).toEqual({
      success: true,
      data: { userId: TARGET },
      warning: "mail-failed",
    });
    expectNoTrace();
  });
});

describe("users.set-role: the previous role", () => {
  it.each([
    ["superadmin", "user"],
    ["superadmin", "admin"],
    ["admin", "user"],
    ["admin", "superadmin"],
    ["user", "superadmin"],
  ])(
    "a superadmin changing %s to %s reports both roles",
    async (previousRole, role) => {
      signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
      mockPrisma.user.findUnique.mockResolvedValue({
        ...PLAIN_USER,
        role: previousRole,
      });

      const result = await setUserRoleCommand({ userId: TARGET, role });

      expect(result).toEqual({
        success: true,
        data: { userId: TARGET, role },
      });
      expect(emitted).toEqual([
        expect.objectContaining({
          name: "users.role-changed",
          actorUserId: SUPERADMIN,
          payload: { userId: TARGET, previousRole, role },
        }),
      ]);
    },
  );

  it.each(["user", "admin"])(
    "%s to the same role succeeds without an event or a queued job",
    async (role) => {
      mockPrisma.user.findUnique.mockResolvedValue({ ...PLAIN_USER, role });

      const result = await setUserRoleCommand({ userId: TARGET, role });

      expect(result).toEqual({
        success: true,
        data: { userId: TARGET, role },
      });
      expectNoTrace();
    },
  );

  it("a change writes no organization audit entry", async () => {
    const result = await SET_ROLE.run();

    expect(result.success).toBe(true);
    expect(emitted).toHaveLength(1);
    expect(audited).toEqual([]);
  });
});

describe("refusals leave no event, no queued job and no audit entry", () => {
  it("demoting the last active admin", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...PLAIN_USER,
      role: "admin",
    });
    mockTx.user.count.mockResolvedValue(0);

    const result = await setUserRoleCommand({ userId: TARGET, role: "user" });

    expect(result).toMatchObject({ success: false, code: "users.last-admin" });
    expectNoTrace();
  });

  it("an admin granting superadmin", async () => {
    const result = await setUserRoleCommand({
      userId: TARGET,
      role: "superadmin",
    });

    expect(result).toMatchObject({
      success: false,
      code: "users.superadmin-target",
    });
    expectNoTrace();
  });

  it.each([
    [BAN, "users.already-suspended"],
    [UNBAN, "users.not-suspended"],
    [REMOVE, "users.remove-failed"],
    [SET_ROLE, "users.set-role-failed"],
  ])("a lost write of $command", async (testCase, code) => {
    mockPrisma.user.findUnique.mockResolvedValue(testCase.stored);
    mockTx.user.updateMany.mockResolvedValue({ count: 0 });
    mockTx.user.deleteMany.mockResolvedValue({ count: 0 });
    mockPrisma.user.updateMany.mockResolvedValue({ count: 0 });

    const result = await testCase.run();

    expect(result).toMatchObject({ success: false, code });
    expectNoTrace();
  });

  it.each([BAN, REMOVE])(
    "$command of the last active admin",
    async (testCase) => {
      mockPrisma.user.findUnique.mockResolvedValue({
        ...PLAIN_USER,
        role: "admin",
      });
      mockTx.user.count.mockResolvedValue(0);

      const result = await testCase.run();

      expect(result).toMatchObject({
        success: false,
        code: "users.last-admin",
      });
      expectNoTrace();
    },
  );

  it("removing the only owner of an organization", async () => {
    soleOwnerOrganizationCount.mockResolvedValue(1);

    const result = await REMOVE.run();

    expect(result).toMatchObject({ success: false, code: "users.last-owner" });
    expectNoTrace();
  });

  it.each([BAN, REMOVE, REVOKE])(
    "$command with sessions in a secondary storage",
    async (testCase) => {
      authOptions.secondaryStorage = { get: vi.fn(), set: vi.fn() };

      const result = await testCase.run();

      expect(result).toMatchObject({
        success: false,
        code: testCase.failureCode,
      });
      expectNoTrace();
    },
  );

  it.each(ALL)("$command by a user who is not an admin", async (testCase) => {
    signIn(SESSION_OF.member, MEMBER_CONTEXT);
    mockPrisma.user.findUnique.mockResolvedValue(testCase.stored);

    const result = await testCase.run();

    expect(result).toMatchObject({ success: false, code: "core.denied" });
    expectNoTrace();
  });

  it.each(ALL)("$command while impersonating", async (testCase) => {
    signIn(SESSION_OF.admin, {
      ...ADMIN_CONTEXT,
      impersonatedBy: SUPERADMIN,
    });
    mockPrisma.user.findUnique.mockResolvedValue(testCase.stored);

    const result = await testCase.run();

    expect(result).toMatchObject({
      success: false,
      code: "core.impersonation-blocked",
    });
    expectNoTrace();
  });

  it.each(ALL)("$command without a session", async (testCase) => {
    mockGetSession.mockResolvedValue(null);

    await expect(testCase.run()).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });

    expectNoTrace();
  });
});
