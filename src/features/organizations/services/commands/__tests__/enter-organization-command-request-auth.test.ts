// @vitest-environment node
import { testId } from "@/test/ids";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetSession,
  mockMemberFindFirst,
  mockOrganizationFindUnique,
  mockSessionUpdate,
  mockTrackAudit,
  sessionState,
  intlState,
} = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockMemberFindFirst: vi.fn(),
  mockOrganizationFindUnique: vi.fn(),
  mockSessionUpdate: vi.fn(),
  mockTrackAudit: vi.fn(),
  sessionState: { activeOrganizationId: "" },
  intlState: {
    locale: "en" as "pl" | "en",
    failTranslations: false,
    translationCalls: 0,
  },
}));

vi.mock("react", async (importOriginal) =>
  (await import("@/test/request-scope")).reactWithRequestScope(
    await importOriginal<object>(),
  ),
);
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ cookie: "session=member" })),
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock(intlState);
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/server-registry.generated", () => ({ gatoConfig: {} }));
vi.mock("@/shared/lib/audit", () => ({
  trackAudit: mockTrackAudit,
  auditActor: vi.fn(),
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: mockMemberFindFirst },
    organization: { findUnique: mockOrganizationFindUnique },
    session: { update: mockSessionUpdate },
  },
}));

import { getOrgContext } from "@/shared/lib/auth/org-context";
import { withRequest } from "@/test/request-scope";
import { enterOrganizationCommand } from "../enter-organization-command";

const ORG_A = testId("org-a");
const ORG_B = testId("org-b");
const ORG_C = testId("org-c");

const ACCESS_DENIED_EN = {
  success: false,
  code: "organizations.no-access",
  error: "You do not have access to this organization",
};

function authoritativeSessionReads(): number {
  return mockGetSession.mock.calls.filter(
    ([options]) =>
      (options as { query?: { disableCookieCache?: boolean } }).query
        ?.disableCookieCache === true,
  ).length;
}

function committedSwitch(options: {
  data: { activeOrganizationId: string };
}): void {
  sessionState.activeOrganizationId = options.data.activeOrganizationId;
}

beforeEach(() => {
  vi.clearAllMocks();
  intlState.locale = "en";
  sessionState.activeOrganizationId = ORG_A;
  mockGetSession.mockImplementation(async () => ({
    user: { id: "user-1", role: "user", email: "member@example.com" },
    session: {
      id: "session-1",
      userId: "user-1",
      activeOrganizationId: sessionState.activeOrganizationId,
    },
  }));
  mockMemberFindFirst.mockResolvedValue({
    id: "member-1",
    role: "member",
    organization: { timezone: "Europe/Warsaw" },
  });
  mockOrganizationFindUnique.mockResolvedValue({
    id: ORG_B,
    timezone: "Europe/Warsaw",
  });
  mockSessionUpdate.mockImplementation(
    async (options: { data: { activeOrganizationId: string } }) => {
      committedSwitch(options);
      return { id: "session-1" };
    },
  );
});

describe("enterOrganizationCommand inside one request", () => {
  it("after getOrgContext the command adds no session read, and the next getOrgContext reads again and sees the new organization", async () => {
    const after = await withRequest(async () => {
      await getOrgContext();
      await getOrgContext();
      const result = await enterOrganizationCommand(ORG_B);
      expect(result).toEqual({ success: true });
      expect(mockGetSession).toHaveBeenCalledTimes(1);
      expect(authoritativeSessionReads()).toBe(1);
      return getOrgContext();
    });

    expect(after).toMatchObject({ userId: "user-1", organizationId: ORG_B });
    expect(authoritativeSessionReads()).toBe(2);
  });

  it("the session the command checks is the authoritative one, not the cookie cache", async () => {
    await withRequest(() => enterOrganizationCommand(ORG_B));

    expect(mockGetSession).toHaveBeenCalledTimes(1);
    expect(authoritativeSessionReads()).toBe(1);
  });

  it("after the session update throws, the next getOrgContext still reads the session again", async () => {
    mockSessionUpdate.mockImplementation(
      async (options: { data: { activeOrganizationId: string } }) => {
        committedSwitch(options);
        throw new Error("session write timed out");
      },
    );

    const after = await withRequest(async () => {
      await getOrgContext();
      await getOrgContext();
      const result = await enterOrganizationCommand(ORG_B);
      expect(result).toEqual(ACCESS_DENIED_EN);
      expect(authoritativeSessionReads()).toBe(1);
      return getOrgContext();
    });

    expect(after).toMatchObject({ organizationId: ORG_B });
    expect(authoritativeSessionReads()).toBe(2);
  });

  it("a context read while the organization is being switched does not outlive the switch", async () => {
    mockSessionUpdate.mockImplementation(
      async (options: { data: { activeOrganizationId: string } }) => {
        await getOrgContext();
        committedSwitch(options);
        return { id: "session-1" };
      },
    );

    const after = await withRequest(async () => {
      await getOrgContext();
      await getOrgContext();
      expect(authoritativeSessionReads()).toBe(1);
      await enterOrganizationCommand(ORG_B);
      return getOrgContext();
    });

    expect(after).toMatchObject({ organizationId: ORG_B });
  });

  it("two switches in one request leave getOrgContext on the second organization", async () => {
    const after = await withRequest(async () => {
      await getOrgContext();
      expect(await enterOrganizationCommand(ORG_B)).toEqual({ success: true });
      expect(await enterOrganizationCommand(ORG_C)).toEqual({ success: true });
      return getOrgContext();
    });

    expect(after).toMatchObject({ organizationId: ORG_C });
    expect(mockSessionUpdate).toHaveBeenCalledTimes(2);
  });

  it("a refused switch leaves getOrgContext on the old organization", async () => {
    mockMemberFindFirst.mockImplementation(
      async (options: { where: { organizationId: string } }) =>
        options.where.organizationId === ORG_A
          ? {
              id: "member-1",
              role: "member",
              organization: { timezone: "Europe/Warsaw" },
            }
          : null,
    );

    const after = await withRequest(async () => {
      await getOrgContext();
      expect(await enterOrganizationCommand(ORG_B)).toEqual(ACCESS_DENIED_EN);
      return getOrgContext();
    });

    expect(after).toMatchObject({ organizationId: ORG_A });
    expect(mockSessionUpdate).not.toHaveBeenCalled();
  });
});
