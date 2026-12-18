// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockPrisma,
  mockGetAdminUserOrNull,
  mockGetOrgContext,
  mockAuthApi,
  mockLogger,
  mockCreateWelcomeUrl,
} = vi.hoisted(() => ({
  mockPrisma: {
    user: { findUnique: vi.fn(), update: vi.fn() },
    invitation: { create: vi.fn(), delete: vi.fn() },
    member: { findUnique: vi.fn() },
  },
  mockGetAdminUserOrNull: vi.fn(),
  mockGetOrgContext: vi.fn(),
  mockAuthApi: { signUpEmail: vi.fn() },
  mockLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
  mockCreateWelcomeUrl: vi.fn(),
}));

vi.mock("@/env", () => ({
  env: {
    MAIL_PROVIDER: undefined,
    EMAIL_FROM: "Gato Project <noreply@example.com>",
    TARGET_ENV: "test",
  },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getAdminUserOrNull: () => mockGetAdminUserOrNull(),
}));
vi.mock("@/shared/lib/auth/org-context", () => ({
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/auth", () => ({ auth: { api: mockAuthApi } }));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/shared/lib/auth/welcome-set-password", () => ({
  createWelcomeSetPasswordUrl: mockCreateWelcomeUrl,
}));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme App", slug: "acme-app" },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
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
vi.mock("@/shared/lib/audit", () => ({ trackAudit: vi.fn() }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import { recordInviteSignupMember } from "@/shared/lib/auth/invite-signup-scope";
import { captureMail } from "@/shared/lib/mail/testing";
import type { MailCapture } from "@/shared/lib/mail/testing";
import { inviteUserCommand } from "../invite-user-command";
import { translationState } from "./users-translations-double";

const WELCOME_URL =
  "https://app.example.com/api/auth/reset-password/tokSecret?callbackURL=%2Fset-password";

const ADMIN_CONTEXT = {
  userId: "admin-1",
  organizationId: "org-1",
  orgRole: "admin",
  userRole: "admin",
  serviceMode: false,
  impersonatedBy: null,
};

const validInput = {
  name: "Eve",
  email: "new@example.com",
  role: "member" as const,
};

let outbox: MailCapture;

beforeEach(() => {
  vi.clearAllMocks();
  translationState.locale = "en";
  translationState.reject = false;
  mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1", role: "admin" });
  mockGetOrgContext.mockResolvedValue(ADMIN_CONTEXT);
  mockPrisma.user.findUnique.mockResolvedValue(null);
  mockPrisma.invitation.create.mockResolvedValue({ id: "inv-1" });
  mockPrisma.invitation.delete.mockResolvedValue({});
  mockAuthApi.signUpEmail.mockImplementation(async () => {
    recordInviteSignupMember("mem-1");
    return { user: { id: "new-user-1" } };
  });
  mockCreateWelcomeUrl.mockResolvedValue(WELCOME_URL);
  outbox = captureMail();
});

afterEach(() => {
  outbox.restore();
});

describe("users.invite welcome mail", () => {
  it("en: sends one direct, sensitive welcome mail in the request locale with the greeting by name", async () => {
    const result = await inviteUserCommand(validInput);

    expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0]).toMatchObject({
      templateId: "users.welcome",
      to: "new@example.com",
      locale: "en",
      subject: "Welcome to Acme App",
      delivery: "direct",
      sensitive: true,
    });
    expect(outbox.sent[0]?.text).toContain("Hi Eve,");
    expect(outbox.sent[0]?.text).toContain(WELCOME_URL);
    expect(outbox.sent[0]?.html).toContain(`href="${WELCOME_URL}"`);
  });

  it("pl: subject and greeting follow the request locale", async () => {
    translationState.locale = "pl";

    await inviteUserCommand(validInput);

    expect(outbox.sent[0]).toMatchObject({
      locale: "pl",
      subject: "Witamy w Acme App",
    });
    expect(outbox.sent[0]?.text).toContain("Cześć Eve,");
  });

  it("a rejected token creation sends no mail and keeps the account with the mail-failed warning", async () => {
    mockCreateWelcomeUrl.mockRejectedValue(new Error("db down"));

    const result = await inviteUserCommand(validInput);

    expect(result).toEqual({
      success: true,
      data: { userId: "new-user-1" },
      warning: "mail-failed",
    });
    expect(outbox.sent).toEqual([]);
  });

  it("a failing provider keeps the account and the invitation and answers the mail-failed warning", async () => {
    outbox.restore();
    outbox = captureMail({ fail: "mail.provider-failed" });

    const result = await inviteUserCommand(validInput);

    expect(result).toEqual({
      success: true,
      data: { userId: "new-user-1" },
      warning: "mail-failed",
    });
    expect(mockPrisma.invitation.delete).not.toHaveBeenCalled();
    expect(mockLogger.error).toHaveBeenCalled();
    expect(JSON.stringify(mockLogger.error.mock.calls)).not.toContain(
      "tokSecret",
    );
    expect(JSON.stringify(mockLogger.error.mock.calls)).not.toContain(
      "new@example.com",
    );
  });

  it("a malformed welcome url is a props error caught as the mail-failed warning, never a throw", async () => {
    mockCreateWelcomeUrl.mockResolvedValue("not a url");

    const result = await inviteUserCommand(validInput);

    expect(result).toEqual({
      success: true,
      data: { userId: "new-user-1" },
      warning: "mail-failed",
    });
    expect(outbox.sent).toEqual([]);
    expect(mockLogger.error).toHaveBeenCalled();
  });

  it("a working capture answers no warning", async () => {
    const result = await inviteUserCommand(validInput);

    expect(result).not.toHaveProperty("warning");
  });

  it("an invalid input sends no mail", async () => {
    const result = await inviteUserCommand({ name: "", email: "x" });

    expect(result.success).toBe(false);
    expect(outbox.sent).toEqual([]);
  });

  it("a caller without the admin role sends no mail", async () => {
    mockGetAdminUserOrNull.mockResolvedValue(null);

    const result = await inviteUserCommand(validInput);

    expect(result.success).toBe(false);
    expect(outbox.sent).toEqual([]);
  });

  it("an existing email sends no mail", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: "u-existing" });

    const result = await inviteUserCommand(validInput);

    expect(result.success).toBe(false);
    expect(outbox.sent).toEqual([]);
  });
});
