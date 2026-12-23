// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { testId } from "@/test/ids";

const {
  mockPrisma,
  mockGetSession,
  mockGetOrgContext,
  mockLogger,
  mockRevalidatePath,
  mockSendMail,
  authOptions,
  timeline,
} = vi.hoisted(() => ({
  mockPrisma: {
    user: { findUnique: vi.fn(), updateMany: vi.fn() },
    twoFactor: { delete: vi.fn(), deleteMany: vi.fn() },
    verification: { deleteMany: vi.fn() },
    session: { deleteMany: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  },
  mockGetSession: vi.fn(),
  mockGetOrgContext: vi.fn(),
  mockLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
  mockRevalidatePath: vi.fn(),
  mockSendMail: vi.fn(),
  authOptions: { secondaryStorage: undefined as unknown },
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
vi.mock("@/shared/lib/mail", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/mail")>()),
  sendEmail: (input: unknown) => mockSendMail(input),
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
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
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
  auditSinks: [
    async (entry: { action: string }) => {
      timeline.push(`audit ${entry.action}`);
    },
  ],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "users.two-factor-reset": {
          id: "probe.two-factor-reset",
          run: () => {
            timeline.push("event");
          },
        },
      },
    },
  ],
}));

import { resetTwoFactorCommand } from "../reset-two-factor-command";
import {
  ADMIN_CONTEXT,
  FAILURES,
  LOCALES,
  SESSION_OF,
} from "./account-command-fixtures";
import { translationState } from "./users-translations-double";

const USER_ID = testId("u1");
const EMAIL = "ann@example.com";

beforeEach(() => {
  vi.clearAllMocks();
  timeline.length = 0;
  authOptions.secondaryStorage = undefined;
  translationState.locale = "en";
  mockGetSession.mockResolvedValue(SESSION_OF.admin);
  mockGetOrgContext.mockResolvedValue(ADMIN_CONTEXT);
  mockPrisma.user.findUnique.mockResolvedValue({
    id: USER_ID,
    email: EMAIL,
    role: "user",
    banned: false,
    banExpires: null,
  });
  mockPrisma.user.updateMany.mockResolvedValue({ count: 1 });
  mockPrisma.twoFactor.deleteMany.mockResolvedValue({ count: 1 });
  mockPrisma.verification.deleteMany.mockResolvedValue({ count: 0 });
  mockPrisma.session.deleteMany.mockResolvedValue({ count: 2 });
  mockPrisma.$transaction.mockImplementation(
    async (work: (tx: unknown) => Promise<unknown>) => {
      const outcome = await work(mockPrisma);
      timeline.push("commit");
      return outcome;
    },
  );
  mockSendMail.mockImplementation(async () => {
    timeline.push("mail");
    return { ok: true, queued: false, id: null };
  });
});

describe("users.reset-two-factor", () => {
  it.each(LOCALES)(
    "is refused in %s when a secondary storage keeps the sessions, before any write",
    async (locale) => {
      translationState.locale = locale;
      authOptions.secondaryStorage = { get: vi.fn(), set: vi.fn() };

      const result = await resetTwoFactorCommand({ userId: USER_ID });

      expect(result).toEqual(FAILURES.resetTwoFactorFailed[locale]);
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
      expect(mockLogger.error.mock.calls).toEqual([
        [expect.stringMatching(/^\[USERS\] \S/), { userId: USER_ID }],
      ]);
      expect(timeline).toEqual([]);
    },
  );

  it.each(LOCALES)(
    "a failing database answers the reset failure in %s, without an event, an audit entry or a mail",
    async (locale) => {
      translationState.locale = locale;
      mockPrisma.session.deleteMany.mockRejectedValue(new Error("boom"));

      const result = await resetTwoFactorCommand({ userId: USER_ID });

      expect(result).toEqual(FAILURES.resetTwoFactorFailed[locale]);
      expect(timeline).toEqual([]);
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    },
  );

  it("sends the mail only after the commit and reports the change once", async () => {
    await resetTwoFactorCommand({ userId: USER_ID });

    expect(timeline[0]).toBe("commit");
    expect([...timeline].sort()).toEqual([
      "audit user.two_factor_reset",
      "commit",
      "event",
      "mail",
    ]);
  });

  it("a mail that throws is a success with the warning, because the reset is stored", async () => {
    mockSendMail.mockRejectedValue(new Error("template failed"));

    const result = await resetTwoFactorCommand({ userId: USER_ID });

    expect(result).toEqual({
      success: true,
      data: { userId: USER_ID },
      warning: "mail-failed",
    });
    expect([...timeline].sort()).toEqual([
      "audit user.two_factor_reset",
      "commit",
      "event",
    ]);
  });

  it("writes no email address to the result or the logs when the mail fails", async () => {
    mockSendMail.mockResolvedValue({ ok: false, code: "mail.provider-failed" });

    const result = await resetTwoFactorCommand({ userId: USER_ID });

    const written = JSON.stringify([
      result,
      mockLogger.info.mock.calls,
      mockLogger.warn.mock.calls,
      mockLogger.error.mock.calls,
    ]);
    expect(result).toMatchObject({ warning: "mail-failed" });
    expect(written).not.toContain(EMAIL);
  });
});
