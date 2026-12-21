// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockPrisma,
  mockGetAdminUserOrNull,
  mockGetOrgContext,
  mockAuthApi,
  mockLogger,
  mockCreateWelcomeUrl,
  settings,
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
  settings: { auth: { magicLink: true, password: { enabled: false } } },
}));

vi.mock("@/env", () => ({
  env: {
    MAIL_PROVIDER: undefined,
    EMAIL_FROM: "Gato Project <noreply@example.com>",
    TARGET_ENV: "test",
    APP_URL: "https://app.example.com",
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
vi.mock("@/gato.config", () => ({ default: settings }));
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
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  mailTransportDescriptors: [],
  gatoConfig: settings,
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
  mockCreateWelcomeUrl.mockRejectedValue(new Error("no reset token"));
  outbox = captureMail();
});

afterEach(() => {
  outbox.restore();
});

describe("users.invite welcome mail with passwords turned off", () => {
  it.each([
    [
      "en",
      "Welcome to Acme App",
      "https://app.example.com/en/sign-in?email=new%40example.com",
    ],
    [
      "pl",
      "Witaj w Acme App",
      "https://app.example.com/sign-in?email=new%40example.com",
    ],
  ] as const)(
    "%s: sends users.welcome-sign-in with the localized sign-in link and needs no reset token",
    async (locale, subject, url) => {
      translationState.locale = locale;

      const result = await inviteUserCommand(validInput);

      expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
      expect(outbox.sent).toHaveLength(1);
      expect(outbox.sent[0]).toMatchObject({
        templateId: "users.welcome-sign-in",
        to: "new@example.com",
        locale,
        subject,
      });
      expect(outbox.sent[0]?.html).toContain(`href="${url}"`);
      expect(outbox.sent[0]?.html).toContain("Eve");
    },
  );

  it("encodes a plus sign in the address", async () => {
    await inviteUserCommand({ ...validInput, email: "new+test@example.com" });

    expect(outbox.sent[0]?.html).toContain(
      'href="https://app.example.com/en/sign-in?email=new%2Btest%40example.com"',
    );
  });

  it("a failing provider keeps the account and answers the mail-failed warning", async () => {
    outbox.restore();
    outbox = captureMail({ fail: "mail.provider-failed" });

    const result = await inviteUserCommand(validInput);

    expect(result).toEqual({
      success: true,
      data: { userId: "new-user-1" },
      warning: "mail-failed",
    });
    expect(outbox.sent.map((entry) => entry.templateId)).toEqual([
      "users.welcome-sign-in",
    ]);
  });

  it("a caller without the admin role sends no mail", async () => {
    mockGetAdminUserOrNull.mockResolvedValue(null);

    const result = await inviteUserCommand(validInput);

    expect(result.success).toBe(false);
    expect(outbox.sent).toEqual([]);
  });
});
