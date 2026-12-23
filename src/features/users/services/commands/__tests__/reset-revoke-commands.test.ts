// @vitest-environment node
import { testId } from "@/test/ids";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RegisteredCommandHook } from "@/shared/lib/commands/define-command";

const {
  mockPrisma,
  mockGetSession,
  mockGetOrgContext,
  mockLogger,
  mockRevalidatePath,
  mockCreateUrl,
  mockSendMail,
  authOptions,
  hookStore,
  emitted,
  rawEmits,
} = vi.hoisted(() => ({
  mockPrisma: {
    user: { findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    session: { deleteMany: vi.fn() },
    verification: { create: vi.fn() },
    $transaction: vi.fn(),
  },
  mockGetSession: vi.fn(),
  mockGetOrgContext: vi.fn(),
  mockLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
  mockRevalidatePath: vi.fn(),
  mockCreateUrl: vi.fn(),
  mockSendMail: vi.fn(),
  authOptions: { secondaryStorage: undefined as unknown },
  hookStore: { entries: [] as RegisteredCommandHook[] },
  emitted: [] as unknown[],
  rawEmits: [] as { name: string; payload: unknown }[],
}));

vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession }, options: authOptions },
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/auth/password-reset-url", () => ({
  createPasswordResetUrl: (userId: string) => mockCreateUrl(userId),
}));
vi.mock("@/shared/lib/mail", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/mail")>()),
  sendEmail: (input: unknown) => mockSendMail(input),
}));
vi.mock("@/shared/lib/events", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/shared/lib/events")>();
  return {
    ...original,
    emitEvent: (
      ...args: Parameters<typeof original.emitEvent>
    ): ReturnType<typeof original.emitEvent> => {
      rawEmits.push({ name: args[1], payload: args[2] });
      return original.emitEvent(...args);
    },
  };
});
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
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
  }),
}));
vi.mock("@/server-registry.generated", () => ({
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: hookStore.entries,
  moduleEvents: [],
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "users.password-reset-sent": {
          id: "probe.reset-sent",
          run: (event: unknown) => {
            emitted.push(event);
          },
        },
        "users.sessions-revoked": {
          id: "probe.revoked",
          run: (event: unknown) => {
            emitted.push(event);
          },
        },
      },
    },
  ],
}));

import { DomainError } from "@/shared/utils/error-handling";
import { revokeUserSessionsCommand } from "../revoke-user-sessions-command";
import { sendPasswordResetCommand } from "../send-password-reset-command";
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

const RESET_URL =
  "http://localhost:3000/api/auth/reset-password/tok123?callbackURL=%2Freset-password";

const TARGET = {
  id: testId("u1"),
  email: "ann@example.com",
  role: "user",
  banned: false,
  banExpires: null,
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

function sideEffects(): unknown[] {
  return [
    ...mockCreateUrl.mock.calls,
    ...mockSendMail.mock.calls,
    ...mockPrisma.session.deleteMany.mock.calls,
    ...mockPrisma.user.updateMany.mock.calls,
    ...mockPrisma.user.update.mock.calls,
    ...mockPrisma.$transaction.mock.calls,
    ...emitted,
  ];
}

function expectNothingHappened() {
  expect(sideEffects()).toEqual([]);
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
  hookStore.entries.length = 0;
  emitted.length = 0;
  rawEmits.length = 0;
  authOptions.secondaryStorage = undefined;
  translationState.locale = "pl";
  translationState.reject = false;
  translationCalls.length = 0;
  signIn(SESSION_OF.admin, ADMIN_CONTEXT);
  mockPrisma.user.findUnique.mockResolvedValue(TARGET);
  mockPrisma.session.deleteMany.mockResolvedValue({ count: 2 });
  mockPrisma.$transaction.mockImplementation(
    async (work: (tx: unknown) => Promise<unknown>) =>
      work({ session: mockPrisma.session }),
  );
  mockCreateUrl.mockResolvedValue(RESET_URL);
  mockSendMail.mockResolvedValue({ ok: true, queued: false, id: null });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("users.send-password-reset: success", () => {
  it("an admin sends a reset to u1: result, one mail to the target address with the generated URL, one event", async () => {
    const result = await sendPasswordResetCommand({ userId: testId("u1") });

    expect(result).toEqual({ success: true, data: { userId: testId("u1") } });
    expect(mockCreateUrl).toHaveBeenCalledTimes(1);
    expect(mockCreateUrl).toHaveBeenCalledWith(testId("u1"));
    expect(mockSendMail).toHaveBeenCalledTimes(1);
    expect(mockSendMail).toHaveBeenCalledWith({
      template: expect.objectContaining({ id: "auth.password-reset" }),
      to: "ann@example.com",
      props: { resetUrl: RESET_URL },
      locale: "pl",
    });
    expect(rawEmits).toEqual([
      { name: "users.password-reset-sent", payload: { userId: testId("u1") } },
    ]);
    expect(emitted).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.password-reset-sent",
        scope: "user",
        organizationId: null,
        actorUserId: testId("a1"),
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: testId("u1") },
      },
    ]);
  });

  it("neither the result, the event nor the logs contain the email address or the URL", async () => {
    const result = await sendPasswordResetCommand({ userId: testId("u1") });

    for (const exposed of [result, emitted, mockLogger.info.mock.calls]) {
      const text = JSON.stringify(exposed);
      expect(text).not.toContain("ann@example.com");
      expect(text).not.toContain("tok123");
    }
  });

  it("the mail goes to the address of the target looked up by id, not to the admin", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...TARGET,
      id: testId("u2"),
      email: "bob@example.com",
    });

    await sendPasswordResetCommand({ userId: testId("u2") });

    expect(mockPrisma.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: testId("u2") } }),
    );
    expect(mockCreateUrl).toHaveBeenCalledWith(testId("u2"));
    expect(mockSendMail).toHaveBeenCalledWith({
      template: expect.objectContaining({ id: "auth.password-reset" }),
      to: "bob@example.com",
      props: { resetUrl: RESET_URL },
      locale: "pl",
    });
  });

  it("a suspended target is allowed", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...TARGET,
      banned: true,
    });

    const result = await sendPasswordResetCommand({ userId: testId("u1") });

    expect(result).toEqual({ success: true, data: { userId: testId("u1") } });
    expect(mockSendMail).toHaveBeenCalledTimes(1);
    expect(emitted).toHaveLength(1);
  });

  it("a second call sends a second mail and a second event", async () => {
    await sendPasswordResetCommand({ userId: testId("u1") });
    await sendPasswordResetCommand({ userId: testId("u1") });

    expect(mockSendMail).toHaveBeenCalledTimes(2);
    expect(emitted).toHaveLength(2);
  });

  it("does not translate a success", async () => {
    await sendPasswordResetCommand({ userId: testId("u1") });

    expect(translationCalls).toEqual([]);
  });
});

describe("users.send-password-reset: mail delivery fails", () => {
  it.each(LOCALES)(
    "an { error } delivery is a success with warning mail-failed under %s, with no event",
    async (locale) => {
      translationState.locale = locale;
      mockSendMail.mockResolvedValue({
        ok: false,
        code: "mail.provider-failed",
      });

      const result = await sendPasswordResetCommand({ userId: testId("u1") });

      expect(result).toEqual({
        success: true,
        data: { userId: testId("u1") },
        warning: "mail-failed",
      });
      expect(emitted).toEqual([]);
      expect(translationCalls).toEqual([]);
    },
  );

  it("the warning result carries no email address", async () => {
    mockSendMail.mockResolvedValue({ ok: false, code: "mail.provider-failed" });

    const result = await sendPasswordResetCommand({ userId: testId("u1") });

    expect(JSON.stringify(result)).not.toContain("ann@example.com");
  });

  it("a suspended target with a failing mail still gets the warning result", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ ...TARGET, banned: true });
    mockSendMail.mockResolvedValue({ ok: false, code: "mail.provider-failed" });

    const result = await sendPasswordResetCommand({ userId: testId("u1") });

    expect(result).toEqual({
      success: true,
      data: { userId: testId("u1") },
      warning: "mail-failed",
    });
    expect(emitted).toEqual([]);
  });

  it.each(LOCALES)(
    "a failing URL generation answers the send failure under %s: no mail, no event",
    async (locale) => {
      translationState.locale = locale;
      mockCreateUrl.mockRejectedValue(new Error("db down"));

      const result = await sendPasswordResetCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.sendResetFailed[locale]);
      expect(mockSendMail).not.toHaveBeenCalled();
      expect(emitted).toEqual([]);
    },
  );

  it("a rejecting translation lookup returns the raw key and logs one error", async () => {
    translationState.reject = true;
    mockCreateUrl.mockRejectedValue(new Error("db down"));

    const result = await sendPasswordResetCommand({ userId: testId("u1") });

    expect(result).toEqual({
      success: false,
      code: "users.send-reset-failed",
      error: "users.send-reset-failed",
    });
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
  });
});

describe("users.send-password-reset: revalidation and unexpected failures", () => {
  it("revalidates the users page once on success", async () => {
    await sendPasswordResetCommand({ userId: testId("u1") });

    expect(mockRevalidatePath).toHaveBeenCalledTimes(1);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/users");
  });

  it.each(LOCALES)(
    "an unexpected failure of the mail library under %s answers the send failure text",
    async (locale) => {
      translationState.locale = locale;
      mockSendMail.mockRejectedValue(new Error("smtp down"));

      const result = await sendPasswordResetCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.sendResetFailed[locale]);
      expect(emitted).toEqual([]);
    },
  );

  it.each(LOCALES)(
    "an unexpected failure of the target lookup under %s answers the send failure text",
    async (locale) => {
      translationState.locale = locale;
      mockPrisma.user.findUnique.mockRejectedValue(new Error("db down"));

      const result = await sendPasswordResetCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.sendResetFailed[locale]);
    },
  );
});

describe("users.revoke-sessions: revalidation and unexpected failures", () => {
  it("revalidates the users page once on success", async () => {
    await revokeUserSessionsCommand({ userId: testId("u1") });

    expect(mockRevalidatePath).toHaveBeenCalledTimes(1);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/users");
  });

  it.each(LOCALES)(
    "an unexpected failure of the target lookup under %s answers the revoke failure text",
    async (locale) => {
      translationState.locale = locale;
      mockPrisma.user.findUnique.mockRejectedValue(new Error("db down"));

      const result = await revokeUserSessionsCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.revokeFailed[locale]);
    },
  );
});

describe("users.revoke-sessions: success", () => {
  it("an admin revokes u1: result, one purge filtered by u1 and one event", async () => {
    const result = await revokeUserSessionsCommand({ userId: testId("u1") });

    expect(result).toEqual({ success: true, data: { userId: testId("u1") } });
    expect(mockPrisma.session.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.session.deleteMany.mock.calls).toEqual([
      [sessionDeleteNaming(testId("u1"))],
    ]);
    expect(rawEmits).toEqual([
      { name: "users.sessions-revoked", payload: { userId: testId("u1") } },
    ]);
    expect(emitted).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.sessions-revoked",
        scope: "user",
        organizationId: null,
        actorUserId: testId("a1"),
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: testId("u1") },
      },
    ]);
  });

  it("the purge uses the requested user id, not the admin's", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      ...TARGET,
      id: testId("u9"),
    });

    await revokeUserSessionsCommand({ userId: testId("u9") });

    expect(mockPrisma.session.deleteMany.mock.calls).toEqual([
      [sessionDeleteNaming(testId("u9"))],
    ]);
  });

  it("the target's ban state and row are not written", async () => {
    await revokeUserSessionsCommand({ userId: testId("u1") });

    expect(mockPrisma.user.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it("a suspended target is allowed", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ ...TARGET, banned: true });

    const result = await revokeUserSessionsCommand({ userId: testId("u1") });

    expect(result).toEqual({ success: true, data: { userId: testId("u1") } });
  });

  it("a target with no sessions still succeeds", async () => {
    mockPrisma.session.deleteMany.mockResolvedValue({ count: 0 });

    const result = await revokeUserSessionsCommand({ userId: testId("u1") });

    expect(result).toEqual({ success: true, data: { userId: testId("u1") } });
    expect(emitted).toHaveLength(1);
  });

  it("does not translate a success", async () => {
    await revokeUserSessionsCommand({ userId: testId("u1") });

    expect(translationCalls).toEqual([]);
  });
});

describe("users.revoke-sessions: failures", () => {
  it.each(LOCALES)(
    "a failing purge answers the revoke failure under %s with no event",
    async (locale) => {
      translationState.locale = locale;
      mockPrisma.session.deleteMany.mockRejectedValue(new Error("boom"));

      const result = await revokeUserSessionsCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.revokeFailed[locale]);
      expect(emitted).toEqual([]);
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    },
  );

  it.each(LOCALES)(
    "a configured secondary storage fails closed under %s: no purge, no event, one error log",
    async (locale) => {
      translationState.locale = locale;
      authOptions.secondaryStorage = { get: vi.fn(), set: vi.fn() };

      const result = await revokeUserSessionsCommand({ userId: testId("u1") });

      expect(result).toEqual(FAILURES.revokeFailed[locale]);
      expect(mockPrisma.session.deleteMany).not.toHaveBeenCalled();
      expect(emitted).toEqual([]);
      expect(mockLogger.error).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(mockLogger.error.mock.calls)).not.toContain(
        "ann@example.com",
      );
    },
  );

  it("a rejecting translation lookup returns the raw key and logs one error", async () => {
    translationState.reject = true;
    mockPrisma.session.deleteMany.mockRejectedValue(new Error("boom"));

    const result = await revokeUserSessionsCommand({ userId: testId("u1") });

    expect(result).toEqual({
      success: false,
      code: "users.revoke-failed",
      error: "users.revoke-failed",
    });
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
  });
});

type CommandCase = {
  name: string;
  run: (input: unknown, confirmation?: unknown) => Promise<unknown>;
  eventName: string;
};

const COMMANDS: CommandCase[] = [
  {
    name: "users.send-password-reset",
    run: (input, confirmation) => sendPasswordResetCommand(input, confirmation),
    eventName: "users.password-reset-sent",
  },
  {
    name: "users.revoke-sessions",
    run: (input, confirmation) =>
      revokeUserSessionsCommand(input, confirmation),
    eventName: "users.sessions-revoked",
  },
];

describe.each(COMMANDS)("$name: shared refusals", (command) => {
  const input = { userId: testId("u1") };

  describe.each(LOCALES)("locale %s", (locale: Locale) => {
    beforeEach(() => {
      translationState.locale = locale;
    });

    it("an admin acting on their own account is refused", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        ...TARGET,
        id: testId("a1"),
        role: "admin",
      });

      const result = await command.run({ userId: testId("a1") });

      expect(result).toEqual(FAILURES.self[locale]);
      expectNothingHappened();
    });

    it("a superadmin acting on their own account is refused", async () => {
      signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
      mockPrisma.user.findUnique.mockResolvedValue({
        ...TARGET,
        id: testId("s1"),
        role: "superadmin",
      });

      const result = await command.run({ userId: testId("s1") });

      expect(result).toEqual(FAILURES.self[locale]);
      expectNothingHappened();
    });

    it("an admin acting on a superadmin is refused", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        ...TARGET,
        id: testId("s2"),
        role: "superadmin",
      });

      const result = await command.run({ userId: testId("s2") });

      expect(result).toEqual(FAILURES.superadminTarget[locale]);
      expectNothingHappened();
    });

    it("an admin acting on an account whose stored role contains superadmin is refused", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        ...TARGET,
        id: testId("mixed-1"),
        role: "user,superadmin",
      });

      const result = await command.run({ userId: testId("mixed-1") });

      expect(result).toEqual(FAILURES.superadminTarget[locale]);
      expectNothingHappened();
    });

    it("an unknown user id is reported as not found", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      const result = await command.run({ userId: testId("ghost") });

      expect(result).toEqual(FAILURES.userNotFound[locale]);
      expectNothingHappened();
    });

    it("an admin acting on another admin succeeds", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        ...TARGET,
        id: testId("a2"),
        role: "admin",
      });

      const result = await command.run({ userId: testId("a2") });

      expect(result).toMatchObject({ success: true });
      expect(emitted).toHaveLength(1);
    });

    it("a superadmin acting on an admin and on another superadmin succeeds", async () => {
      signIn(SESSION_OF.superadmin, SUPERADMIN_MEMBER_CONTEXT);
      mockPrisma.user.findUnique.mockResolvedValue({
        ...TARGET,
        id: testId("a2"),
        role: "admin",
      });
      const onAdmin = await command.run({ userId: testId("a2") });
      mockPrisma.user.findUnique.mockResolvedValue({
        ...TARGET,
        id: testId("s2"),
        role: "superadmin",
      });
      const onSuperadmin = await command.run({ userId: testId("s2") });

      expect(onAdmin).toMatchObject({ success: true });
      expect(onSuperadmin).toMatchObject({ success: true });
    });

    it.each([
      ["a member", SESSION_OF.member, MEMBER_CONTEXT, testId("m1")],
      ["an organization owner", SESSION_OF.owner, OWNER_CONTEXT, testId("o1")],
    ] as const)(
      "%s without a global admin role is denied with one admin-guard warning and nothing read or done",
      async (_label, session, context, userId) => {
        signIn(session, context);

        const result = await command.run(input);

        expect(result).toEqual(FAILURES.denied[locale]);
        expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
        expectNothingHappened();
        const refusals = mockLogger.warn.mock.calls.filter(
          ([message]) => message === "global admin access refused",
        );
        expect(refusals).toEqual([["global admin access refused", { userId }]]);
      },
    );

    it("a session whose role still says admin but whose context says user is denied", async () => {
      signIn(SESSION_OF.admin, { ...ADMIN_CONTEXT, userRole: "user" });

      const result = await command.run(input);

      expect(result).toEqual(FAILURES.denied[locale]);
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
      expectNothingHappened();
    });

    it("no session at all propagates the sign-in redirect before the context is read and nothing happens", async () => {
      mockGetSession.mockResolvedValue(null);

      await expect(command.run(input)).rejects.toMatchObject({
        digest: "NEXT_REDIRECT;replace;/sign-in;307;",
      });

      expect(mockGetOrgContext).not.toHaveBeenCalled();
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
      expectNothingHappened();
    });

    it("an impersonation session is refused before anything is read", async () => {
      signIn(SESSION_OF.admin, ADMIN_CONTEXT, testId("s1"));

      const result = await command.run(input);

      expect(result).toEqual(FAILURES.impersonating[locale]);
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
      expectNothingHappened();
    });

    it.each([
      ["an empty object", {}],
      ["null", null],
      ["a string", testId("u1")],
      ["an empty user id", { userId: "" }],
      ["a numeric user id", { userId: 1 }],
    ])("%s is reported as invalid data", async (_label, badInput) => {
      const result = await command.run(badInput);

      expect(result).toEqual(FAILURES.invalidInput[locale]);
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
      expectNothingHappened();
    });
  });

  describe("service mode", () => {
    beforeEach(() => {
      signIn(SESSION_OF.superadmin, SUPERADMIN_SERVICE_CONTEXT);
    });

    it.each(LOCALES)(
      "a superadmin without membership and without confirmation gets the core text under %s, nothing read",
      async (locale) => {
        translationState.locale = locale;

        const result = await command.run(input);

        expect(result).toEqual(SERVICE_MODE_RESULTS[locale]);
        expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
        expectNothingHappened();
      },
    );

    it("a confirmation for the active organization succeeds and the event carries neither the organization nor the service mode", async () => {
      const result = await command.run(input, {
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

    it("a confirmation for another organization is refused with the same text", async () => {
      const result = await command.run(input, {
        serviceModeConfirmed: true,
        organizationId: testId("org-2"),
      });

      expect(result).toEqual(SERVICE_MODE_RESULT);
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
      expectNothingHappened();
    });

    it("a confirmation that does not say it is confirmed is refused", async () => {
      const result = await command.run(input, {
        serviceModeConfirmed: false,
        organizationId: ORG_ID,
      });

      expect(result).toEqual(SERVICE_MODE_RESULT);
      expectNothingHappened();
    });
  });

  it("an admin who is a member of the organization is refused on a stale confirmation for another organization", async () => {
    const stale = await command.run(input, {
      serviceModeConfirmed: true,
      organizationId: testId("org-2"),
    });

    expect(stale).toEqual(SERVICE_MODE_RESULT);
    expectNothingHappened();
  });

  describe("a before hook", () => {
    it.each(LOCALES)(
      "that throws a DomainError keeps its own text under %s and nothing is done",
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

        const result = await command.run(input);

        expect(result).toEqual({
          success: false,
          error: "Konto rozliczeniowe",
        });
        expectNothingHappened();
      },
    );
  });
});
