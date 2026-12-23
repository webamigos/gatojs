// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockEnv, mockLogger, mockSendEmail } = vi.hoisted(() => ({
  mockPrisma: {
    session: { create: vi.fn() },
    member: { findFirst: vi.fn() },
    user: { findUnique: vi.fn(), findFirst: vi.fn() },
    organization: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "https://app.example.com/",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
    MAIL_PROVIDER: undefined as string | undefined,
    EMAIL_FROM: "Gato Project <noreply@example.com>",
    TARGET_ENV: "test",
  },
  mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
  mockSendEmail: vi.fn(),
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: mockPrisma,
  authPrisma: mockPrisma,
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme App", slug: "acme-app" },
}));
vi.mock("@/shared/lib/mail", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/mail")>()),
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

import { auth } from "../index";

type ResetHook = (
  data: { user: { email: string }; url: string; token: string },
  request?: Request,
) => Promise<void>;

const sendResetPassword = auth.options.emailAndPassword
  ?.sendResetPassword as unknown as ResetHook;

const RESET_DATA = {
  user: { email: "ann@example.com" },
  url: "https://app.example.com/reset-password/tok123?callbackURL=%2F",
  token: "tok123",
};

beforeEach(() => {
  mockLogger.error.mockReset();
  mockSendEmail.mockReset();
});

describe("auth mail hook logging", () => {
  it("a delivered mail logs no error", async () => {
    mockSendEmail.mockResolvedValue({ ok: true, queued: false, id: "m1" });

    await expect(sendResetPassword(RESET_DATA)).resolves.toBeUndefined();

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("a failed result logs the code once and does not throw", async () => {
    mockSendEmail.mockResolvedValue({
      ok: false,
      code: "mail.provider-failed",
    });

    await expect(sendResetPassword(RESET_DATA)).resolves.toBeUndefined();

    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith("[AUTH] Mail not delivered", {
      code: "mail.provider-failed",
    });
  });

  it("a thrown Error logs its name only and does not throw", async () => {
    mockSendEmail.mockRejectedValue(new TypeError("secret ann@example.com"));

    await expect(sendResetPassword(RESET_DATA)).resolves.toBeUndefined();

    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "[AUTH] Mail could not be sent",
      { err: "TypeError" },
    );
  });

  it("a thrown non-Error logs unknown and does not throw", async () => {
    mockSendEmail.mockRejectedValue("x");

    await expect(sendResetPassword(RESET_DATA)).resolves.toBeUndefined();

    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "[AUTH] Mail could not be sent",
      { err: "unknown" },
    );
  });
});
