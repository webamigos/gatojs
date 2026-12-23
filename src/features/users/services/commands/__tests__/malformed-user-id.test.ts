// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { testId } from "@/test/ids";

const {
  mockPrisma,
  mockTx,
  mockGetSession,
  mockGetOrgContext,
  mockImpersonateUser,
  mockRequestPasswordReset,
} = vi.hoisted(() => ({
  mockTx: {
    user: { updateMany: vi.fn(), count: vi.fn(), delete: vi.fn() },
    session: { deleteMany: vi.fn() },
    member: { findMany: vi.fn(), deleteMany: vi.fn(), count: vi.fn() },
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
  },
  mockPrisma: {
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    session: {
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
      findMany: vi.fn(),
    },
    member: { findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    $transaction: vi.fn(),
  },
  mockGetSession: vi.fn(),
  mockGetOrgContext: vi.fn(),
  mockImpersonateUser: vi.fn(),
  mockRequestPasswordReset: vi.fn(),
}));

vi.mock("@/env", () => ({
  env: { ADMIN_IMPERSONATION: false, APP_URL: "http://localhost:3000" },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/auth", () => ({
  auth: {
    api: {
      getSession: mockGetSession,
      impersonateUser: mockImpersonateUser,
      requestPasswordReset: mockRequestPasswordReset,
    },
    options: { secondaryStorage: undefined },
  },
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/auth/forward-auth-cookies", () => ({
  forwardAuthCookies: vi.fn(),
}));
vi.mock(
  "@/features/organizations/services/queries/default-organization-query",
  () => ({ getDefaultActiveOrganizationId: vi.fn() }),
);
vi.mock("@/shared/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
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
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import { banUserCommand } from "../ban-user-command";
import { removeUserCommand } from "../remove-user-command";
import { resetTwoFactorCommand } from "../reset-two-factor-command";
import { revokeUserSessionsCommand } from "../revoke-user-sessions-command";
import { sendPasswordResetCommand } from "../send-password-reset-command";
import { setUserRoleCommand } from "../set-user-role-command";
import { startImpersonationCommand } from "../start-impersonation-command";
import { unbanUserCommand } from "../unban-user-command";
import {
  ADMIN_CONTEXT,
  SESSION_OF,
  SUPERADMIN_MEMBER_CONTEXT,
} from "./account-command-fixtures";
import { translationState } from "./users-translations-double";

const USER_NOT_FOUND = {
  pl: {
    success: false,
    code: "users.user-not-found",
    error: "Nie znaleziono użytkownika",
  },
  en: {
    success: false,
    code: "users.user-not-found",
    error: "User not found",
  },
} as const;

const EXISTING_TARGET = {
  id: testId("target"),
  email: "target@example.com",
  role: "user",
  banned: true,
  banExpires: null,
};

type Run = (userId: unknown) => Promise<unknown>;

const COMMANDS: [string, Run][] = [
  ["set role", (userId) => setUserRoleCommand({ userId, role: "admin" })],
  ["remove", (userId) => removeUserCommand({ userId })],
  [
    "start impersonation",
    (userId) => startImpersonationCommand({ userId, reason: "TICKET-42" }),
  ],
  [
    "ban",
    (userId) => banUserCommand({ userId, reason: "spam", duration: "7d" }),
  ],
  ["unban", (userId) => unbanUserCommand({ userId })],
  ["send password reset", (userId) => sendPasswordResetCommand({ userId })],
  ["revoke sessions", (userId) => revokeUserSessionsCommand({ userId })],
  ["reset two-factor", (userId) => resetTwoFactorCommand({ userId })],
];

function userQueries(): unknown[] {
  return [
    ...mockPrisma.user.findUnique.mock.calls,
    ...mockPrisma.user.findFirst.mock.calls,
    ...mockPrisma.user.updateMany.mock.calls,
    ...mockPrisma.user.update.mock.calls,
    ...mockPrisma.user.delete.mock.calls,
    ...mockPrisma.$transaction.mock.calls,
  ];
}

function signInAsSuperadmin() {
  mockGetSession.mockResolvedValue({
    user: SESSION_OF.superadmin.user,
    session: {},
  });
  mockGetOrgContext.mockResolvedValue(SUPERADMIN_MEMBER_CONTEXT);
}

beforeEach(() => {
  vi.clearAllMocks();
  translationState.locale = "pl";
  translationState.reject = false;
  mockGetSession.mockResolvedValue({
    user: SESSION_OF.admin.user,
    session: {},
  });
  mockGetOrgContext.mockResolvedValue(ADMIN_CONTEXT);
  mockPrisma.user.findUnique.mockResolvedValue(EXISTING_TARGET);
  mockPrisma.user.findFirst.mockResolvedValue(EXISTING_TARGET);
  mockPrisma.user.updateMany.mockResolvedValue({ count: 1 });
  mockPrisma.$transaction.mockImplementation(async (work: unknown) =>
    typeof work === "function" ? work(mockTx) : work,
  );
  mockTx.user.updateMany.mockResolvedValue({ count: 1 });
  mockTx.user.count.mockResolvedValue(5);
  mockTx.member.findMany.mockResolvedValue([]);
  mockTx.member.count.mockResolvedValue(0);
  mockTx.$executeRaw.mockResolvedValue(0);
  mockTx.$queryRaw.mockResolvedValue([]);
  mockImpersonateUser.mockResolvedValue({ session: {}, user: {} });
  mockRequestPasswordReset.mockResolvedValue({ status: true });
});

describe.each(COMMANDS)("%s with a malformed user id", (_label, run) => {
  it.each(["user-1", "u1", "clx0d9k2b0000abcd12345678", "nie-istnieje"])(
    "%j is answered as an unknown user and no user row is read",
    async (userId) => {
      const result = await run(userId);

      expect(result).toEqual(USER_NOT_FOUND.pl);
      expect(userQueries()).toEqual([]);
    },
  );

  it("answers in English when the request locale is en", async () => {
    translationState.locale = "en";

    const result = await run("user-1");

    expect(result).toEqual(USER_NOT_FOUND.en);
    expect(userQueries()).toEqual([]);
  });

  it("a superadmin gets the same answer for a malformed id", async () => {
    signInAsSuperadmin();

    const result = await run("user-1");

    expect(result).toEqual(USER_NOT_FOUND.pl);
    expect(userQueries()).toEqual([]);
  });
});

describe.each(COMMANDS)("%s with a well-formed unknown id", (_label, run) => {
  it("is answered as an unknown user, as before", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    mockPrisma.user.findFirst.mockResolvedValue(null);

    const result = await run(testId("absent"));

    expect(result).toEqual(USER_NOT_FOUND.pl);
  });
});

describe("set role with an upper-case user id", () => {
  it("looks the user up by the lower-case id", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);

    await setUserRoleCommand({
      userId: "87590A0B-B019-8FE3-A98A-A0A463001A0D",
      role: "admin",
    });

    expect(mockPrisma.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "87590a0b-b019-8fe3-a98a-a0a463001a0d" },
      }),
    );
  });
});
