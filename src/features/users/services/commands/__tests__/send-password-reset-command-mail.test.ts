// @vitest-environment node
import { testId } from "@/test/ids";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockPrisma,
  mockGetSession,
  mockGetOrgContext,
  mockLogger,
  mockCreateUrl,
  emitted,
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
  mockCreateUrl: vi.fn(),
  emitted: [] as { name: string }[],
}));

vi.mock("@/env", () => ({
  env: {
    MAIL_PROVIDER: undefined,
    EMAIL_FROM: "Gato Project <noreply@example.com>",
    TARGET_ENV: "test",
  },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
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
vi.mock("@/shared/lib/auth/password-reset-url", () => ({
  createPasswordResetUrl: (userId: string) => mockCreateUrl(userId),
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
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "users.password-reset-sent": {
          id: "probe.reset-sent",
          run: (event: { name: string }) => {
            emitted.push(event);
          },
        },
      },
    },
  ],
}));

import { captureMail } from "@/shared/lib/mail/testing";
import type { MailCapture } from "@/shared/lib/mail/testing";
import { sendPasswordResetCommand } from "../send-password-reset-command";
import { ADMIN_CONTEXT, SESSION_OF } from "./account-command-fixtures";
import { translationState } from "./users-translations-double";

const RESET_URL =
  "https://app.example.com/api/auth/reset-password/tokSecret?callbackURL=%2Freset-password";

const TARGET = {
  id: testId("u1"),
  email: "ann@example.com",
  role: "user",
  banned: false,
  banReason: null,
  banExpires: null,
};

let outbox: MailCapture;

beforeEach(() => {
  vi.clearAllMocks();
  emitted.length = 0;
  translationState.locale = "en";
  translationState.reject = false;
  translationState.rejectLocale = false;
  mockGetSession.mockResolvedValue({
    user: SESSION_OF.admin.user,
    session: {},
  });
  mockGetOrgContext.mockResolvedValue(ADMIN_CONTEXT);
  mockPrisma.user.findUnique.mockResolvedValue(TARGET);
  mockCreateUrl.mockResolvedValue(RESET_URL);
  outbox = captureMail();
});

afterEach(() => {
  outbox.restore();
});

describe("users.send-password-reset mail", () => {
  it("a working send emits the event once and the mail is the direct, sensitive reset template", async () => {
    const result = await sendPasswordResetCommand({ userId: testId("u1") });

    expect(result).toEqual({ success: true, data: { userId: testId("u1") } });
    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0]).toMatchObject({
      templateId: "auth.password-reset",
      to: "ann@example.com",
      locale: "en",
      subject: "Reset your password",
      delivery: "direct",
      sensitive: true,
    });
    expect(outbox.sent[0]?.text).toContain(RESET_URL);
    expect(emitted.map((event) => event.name)).toEqual([
      "users.password-reset-sent",
    ]);
  });

  it("pl: the mail follows the request locale", async () => {
    translationState.locale = "pl";

    await sendPasswordResetCommand({ userId: testId("u1") });

    expect(outbox.sent[0]).toMatchObject({
      locale: "pl",
      subject: "Zresetuj hasło",
    });
  });

  it("a failing provider answers success with the mail-failed warning and emits no event", async () => {
    outbox.restore();
    outbox = captureMail({ fail: "mail.provider-failed" });

    const result = await sendPasswordResetCommand({ userId: testId("u1") });

    expect(result).toEqual({
      success: true,
      data: { userId: testId("u1") },
      warning: "mail-failed",
    });
    expect(emitted).toEqual([]);
    const logged = JSON.stringify([
      ...mockLogger.warn.mock.calls,
      ...mockLogger.error.mock.calls,
      ...mockLogger.info.mock.calls,
    ]);
    expect(logged).not.toContain("tokSecret");
    expect(logged).not.toContain("ann@example.com");
  });

  it("a locale lookup that throws returns the users.send-reset-failed failure, sends nothing and emits no event", async () => {
    translationState.rejectLocale = true;

    const result = await sendPasswordResetCommand({ userId: testId("u1") });

    expect(result).toMatchObject({
      success: false,
      code: "users.send-reset-failed",
    });
    expect(outbox.sent).toEqual([]);
    expect(emitted).toEqual([]);
  });

  it("a mail props error returns the users.send-reset-failed failure and logs without the link", async () => {
    mockCreateUrl.mockResolvedValue("tokSecret is not a url");

    const result = await sendPasswordResetCommand({ userId: testId("u1") });

    expect(result).toMatchObject({
      success: false,
      code: "users.send-reset-failed",
    });
    expect(outbox.sent).toEqual([]);
    expect(emitted).toEqual([]);
    const logged = JSON.stringify([
      ...mockLogger.warn.mock.calls,
      ...mockLogger.error.mock.calls,
      ...mockLogger.info.mock.calls,
    ]);
    expect(logged).not.toContain("tokSecret");
    expect(logged).not.toContain("ann@example.com");
  });

  it("a caller without the admin role sends no mail", async () => {
    mockGetSession.mockResolvedValue(null);

    const result = await sendPasswordResetCommand({ userId: testId("u1") });

    expect(result.success).toBe(false);
    expect(outbox.sent).toEqual([]);
    expect(emitted).toEqual([]);
  });

  it("an invalid input sends no mail", async () => {
    const result = await sendPasswordResetCommand({ userId: "" });

    expect(result.success).toBe(false);
    expect(outbox.sent).toEqual([]);
  });

  it("an unknown target sends no mail", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);

    const result = await sendPasswordResetCommand({ userId: testId("ghost") });

    expect(result.success).toBe(false);
    expect(outbox.sent).toEqual([]);
  });
});
