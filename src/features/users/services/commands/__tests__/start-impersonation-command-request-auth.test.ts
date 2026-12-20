// @vitest-environment node
import { testId } from "@/test/ids";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockPrisma,
  mockGetSession,
  mockImpersonateUser,
  mockDefaultOrganization,
  sessionState,
} = vi.hoisted(() => ({
  mockPrisma: {
    user: { findUnique: vi.fn(), findFirst: vi.fn() },
    session: { create: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
    member: { findFirst: vi.fn() },
    organization: { findUnique: vi.fn() },
  },
  mockGetSession: vi.fn(),
  mockImpersonateUser: vi.fn(),
  mockDefaultOrganization: vi.fn(),
  sessionState: {
    current: null as null | {
      user: { id: string; role: string };
      session: { activeOrganizationId: string; impersonatedBy: string | null };
    },
  },
}));

vi.mock("react", async (importOriginal) =>
  (await import("@/test/request-scope")).reactWithRequestScope(
    await importOriginal<object>(),
  ),
);
vi.mock("@/env", () => ({ env: { ADMIN_IMPERSONATION: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/auth", () => ({
  auth: {
    api: { getSession: mockGetSession, impersonateUser: mockImpersonateUser },
    options: { secondaryStorage: undefined },
  },
}));
vi.mock("@/shared/lib/auth/forward-auth-cookies", () => ({
  forwardAuthCookies: vi.fn(),
}));
vi.mock(
  "@/features/organizations/services/queries/default-organization-query",
  () => ({ getDefaultActiveOrganizationId: mockDefaultOrganization }),
);
vi.mock("@/shared/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ cookie: "session=superadmin" })),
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

import { getOrgContext } from "@/shared/lib/auth/org-context";
import { withRequest } from "@/test/request-scope";
import { startImpersonationCommand } from "../start-impersonation-command";
import { ORG_ID } from "./account-command-fixtures";
import { translationState } from "./users-translations-double";

const SUPERADMIN_ID = testId("s1");
const TARGET_ID = testId("u-target");
const INPUT = { userId: TARGET_ID, reason: "TICKET-42" };

const IMPERSONATED_CONTEXT = {
  userId: TARGET_ID,
  organizationId: ORG_ID,
  orgRole: "member",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: SUPERADMIN_ID,
  timezone: "Europe/Warsaw",
};

function switchToTarget(): void {
  sessionState.current = {
    user: { id: TARGET_ID, role: "user" },
    session: { activeOrganizationId: ORG_ID, impersonatedBy: SUPERADMIN_ID },
  };
}

function authoritativeSessionReads(): number {
  return mockGetSession.mock.calls.filter(
    ([options]) =>
      (options as { query?: { disableCookieCache?: boolean } }).query
        ?.disableCookieCache === true,
  ).length;
}

beforeEach(() => {
  vi.clearAllMocks();
  translationState.locale = "en";
  translationState.reject = false;
  sessionState.current = {
    user: { id: SUPERADMIN_ID, role: "superadmin" },
    session: { activeOrganizationId: ORG_ID, impersonatedBy: null },
  };
  mockGetSession.mockImplementation(async () => sessionState.current);
  mockPrisma.member.findFirst.mockImplementation(
    async (args: { where: { userId: string } }) => ({
      role: args.where.userId === SUPERADMIN_ID ? "owner" : "member",
      organization: { timezone: "Europe/Warsaw" },
    }),
  );
  mockPrisma.user.findUnique.mockResolvedValue({
    id: TARGET_ID,
    email: "target@example.com",
    name: "Target",
    role: "user",
    banned: false,
    banExpires: null,
  });
  mockPrisma.session.deleteMany.mockResolvedValue({ count: 1 });
  mockDefaultOrganization.mockResolvedValue(ORG_ID);
  mockImpersonateUser.mockImplementation(async () => {
    switchToTarget();
    return {
      headers: new Headers(),
      response: { user: {}, session: { id: "session-imp" } },
    };
  });
});

describe("startImpersonationCommand inside one request", () => {
  it("reads the session once for the admin check and the context of the command", async () => {
    await withRequest(async () => {
      const result = await startImpersonationCommand(INPUT);
      expect(result).toEqual({ success: true, data: { userId: TARGET_ID } });
    });

    expect(authoritativeSessionReads()).toBe(1);
  });

  it("after impersonateUser succeeds, the next getOrgContext reads again and sees the impersonated user", async () => {
    const after = await withRequest(async () => {
      await startImpersonationCommand(INPUT);
      expect(authoritativeSessionReads()).toBe(1);
      return getOrgContext();
    });

    expect(after).toEqual(IMPERSONATED_CONTEXT);
    expect(authoritativeSessionReads()).toBe(2);
  });

  it("after impersonateUser fails, the next getOrgContext still reads again", async () => {
    mockImpersonateUser.mockImplementation(async () => {
      switchToTarget();
      throw new Error("impersonation write timed out");
    });

    const after = await withRequest(async () => {
      const result = await startImpersonationCommand(INPUT);
      expect(result).toMatchObject({
        success: false,
        code: "users.impersonation-start-failed",
      });
      expect(authoritativeSessionReads()).toBe(1);
      return getOrgContext();
    });

    expect(after).toEqual(IMPERSONATED_CONTEXT);
    expect(authoritativeSessionReads()).toBe(2);
  });

  it("a context read while the impersonation starts does not outlive the start", async () => {
    mockImpersonateUser.mockImplementation(async () => {
      await getOrgContext();
      switchToTarget();
      return {
        headers: new Headers(),
        response: { user: {}, session: { id: "session-imp" } },
      };
    });

    const after = await withRequest(async () => {
      await startImpersonationCommand(INPUT);
      expect(authoritativeSessionReads()).toBe(1);
      return getOrgContext();
    });

    expect(after).toEqual(IMPERSONATED_CONTEXT);
  });
});
