// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetOrgContext, mockGetAdminUserOrNull, mockRequireModuleAccess } =
  vi.hoisted(() => ({
    mockGetOrgContext: vi.fn(),
    mockGetAdminUserOrNull: vi.fn(),
    mockRequireModuleAccess: vi.fn(),
  }));

const touched = vi.hoisted(() => ({ paths: [] as string[] }));

function forbidden(path: string): never {
  touched.paths.push(path);
  throw new Error(`unexpected access: ${path}`);
}

function trap(path: string): object {
  return new Proxy(function trapTarget() {}, {
    get: (_target, property) => forbidden(`${path}.${String(property)}`),
    apply: () => forbidden(`${path}()`),
  });
}

vi.mock("@/env", () => ({
  env: { ADMIN_IMPERSONATION: false, MULTI_ORG: false },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: trap("prisma") }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: trap("auth.api"), options: { secondaryStorage: undefined } },
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getAdminUserOrNull: () => mockGetAdminUserOrNull(),
  getImpersonatedByUserId: async () => null,
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: (key: string) => mockRequireModuleAccess(key),
}));
vi.mock("@/shared/lib/mailer", () => ({
  sendWelcomeSetPasswordEmail: vi.fn(() => forbidden("mailer.welcome")),
  sendPasswordResetEmail: vi.fn(() => forbidden("mailer.reset")),
  sendOrganizationInvitationEmail: vi.fn(() => forbidden("mailer.invite")),
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import { banUserCommand } from "../ban-user-command";
import { inviteUserCommand } from "../invite-user-command";
import { removeUserCommand } from "../remove-user-command";
import { resetTwoFactorCommand } from "../reset-two-factor-command";
import { revokeUserSessionsCommand } from "../revoke-user-sessions-command";
import { sendPasswordResetCommand } from "../send-password-reset-command";
import { setOrganizationRoleCommand } from "../set-organization-role-command";
import { setUserRoleCommand } from "../set-user-role-command";
import { startImpersonationCommand } from "../start-impersonation-command";
import { unbanUserCommand } from "../unban-user-command";

const USER_ID = "11111111-1111-4111-8111-111111111111";

const BLOCKED = {
  success: false,
  code: "core.impersonation-blocked",
  error:
    "This action is not available while you act as another user. Return to your own account first.",
};

const COMMANDS: [string, (input: unknown) => Promise<unknown>, unknown][] = [
  ["users.ban", banUserCommand, { userId: USER_ID, reason: "abuse" }],
  ["users.unban", unbanUserCommand, { userId: USER_ID }],
  ["users.set-role", setUserRoleCommand, { userId: USER_ID, role: "admin" }],
  [
    "users.set-organization-role",
    setOrganizationRoleCommand,
    { userId: USER_ID, role: "member" },
  ],
  ["users.send-password-reset", sendPasswordResetCommand, { userId: USER_ID }],
  ["users.revoke-sessions", revokeUserSessionsCommand, { userId: USER_ID }],
  ["users.reset-two-factor", resetTwoFactorCommand, { userId: USER_ID }],
  ["users.remove", removeUserCommand, { userId: USER_ID }],
  [
    "users.invite",
    inviteUserCommand,
    { name: "New User", email: "new@a.example", role: "member" },
  ],
  [
    "users.start-impersonation",
    startImpersonationCommand,
    { userId: USER_ID, reason: "TICKET-1" },
  ],
];

function impersonatedAdmin() {
  return {
    userId: "target-admin",
    organizationId: "org-a",
    orgRole: "owner",
    userRole: "admin",
    serviceMode: false,
    timezone: "UTC",
    impersonatedBy: "u-super",
  };
}

beforeEach(() => {
  touched.paths.length = 0;
  mockGetOrgContext.mockReset();
  mockGetOrgContext.mockImplementation(async () => impersonatedAdmin());
  mockRequireModuleAccess.mockReset();
  mockRequireModuleAccess.mockImplementation(async () => impersonatedAdmin());
  mockGetAdminUserOrNull.mockReset();
  mockGetAdminUserOrNull.mockResolvedValue({
    id: "target-admin",
    role: "admin",
  });
});

describe("every users admin command while impersonating", () => {
  it.each(COMMANDS)(
    "%s returns core.impersonation-blocked and touches neither Prisma nor better-auth",
    async (_key, command, input) => {
      const result = await command(input);

      expect(result).toEqual(BLOCKED);
      expect(touched.paths).toEqual([]);
    },
  );

  it.each(COMMANDS)(
    "%s is blocked with the superadmin service-mode context and no confirmation",
    async (_key, command, input) => {
      mockGetOrgContext.mockImplementation(async () => ({
        ...impersonatedAdmin(),
        userRole: "superadmin",
        serviceMode: true,
      }));
      mockRequireModuleAccess.mockImplementation(async () => ({
        ...impersonatedAdmin(),
        userRole: "superadmin",
        serviceMode: true,
      }));

      const result = await command(input);

      expect(result).toEqual(BLOCKED);
      expect(touched.paths).toEqual([]);
    },
  );
});
