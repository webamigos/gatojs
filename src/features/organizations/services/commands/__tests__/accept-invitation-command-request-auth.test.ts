// @vitest-environment node
import { APIError } from "better-auth/api";
import { testId } from "@/test/ids";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetSession,
  mockAcceptInvitation,
  mockSetActiveOrganization,
  mockMemberFindFirst,
  sessionState,
  intlState,
} = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockAcceptInvitation: vi.fn(),
  mockSetActiveOrganization: vi.fn(),
  mockMemberFindFirst: vi.fn(),
  sessionState: { activeOrganizationId: "org-1" },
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
  auth: {
    api: {
      getSession: mockGetSession,
      acceptInvitation: mockAcceptInvitation,
      setActiveOrganization: mockSetActiveOrganization,
    },
  },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ cookie: "session=invitee" })),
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
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: mockMemberFindFirst },
    organization: {
      findUnique: vi.fn(async () => ({ timezone: "Europe/Warsaw" })),
    },
  },
}));

import { getOrgContext } from "@/shared/lib/auth/org-context";
import { withRequest } from "@/test/request-scope";
import { acceptInvitationCommand } from "../accept-invitation-command";

const INVITATION = { invitationId: testId("inv-1") };

const INVALID_EN = {
  success: false,
  code: "organizations.invitation-invalid",
  error: "Invalid invitation",
};

const ACCEPT_FAILED_EN = {
  success: false,
  code: "organizations.accept-failed",
  error: "Could not accept the invitation",
};

function authoritativeSessionReads(): number {
  return mockGetSession.mock.calls.filter(
    ([options]) =>
      (options as { query?: { disableCookieCache?: boolean } }).query
        ?.disableCookieCache === true,
  ).length;
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionState.activeOrganizationId = "org-1";
  mockGetSession.mockImplementation(async () => ({
    user: { id: "user-1", role: "user", email: "invitee@example.com" },
    session: {
      id: "session-1",
      activeOrganizationId: sessionState.activeOrganizationId,
    },
  }));
  mockMemberFindFirst.mockResolvedValue({
    role: "member",
    organization: { timezone: "Europe/Warsaw" },
  });
  mockAcceptInvitation.mockResolvedValue({
    invitation: { id: testId("inv-1"), organizationId: "org-2" },
    member: { id: "member-1", organizationId: "org-2" },
  });
  mockSetActiveOrganization.mockImplementation(
    async (options: { body: { organizationId: string } }) => {
      sessionState.activeOrganizationId = options.body.organizationId;
      return { id: options.body.organizationId };
    },
  );
});

describe("acceptInvitationCommand inside one request", () => {
  it("after setActiveOrganization resolves, the next getOrgContext reads the session again and sees org-2", async () => {
    const after = await withRequest(async () => {
      await getOrgContext();
      await getOrgContext();
      const result = await acceptInvitationCommand(INVITATION);
      expect(result).toEqual({
        success: true,
        data: { organizationId: "org-2" },
      });
      expect(authoritativeSessionReads()).toBe(1);
      return getOrgContext();
    });

    expect(after).toMatchObject({ userId: "user-1", organizationId: "org-2" });
    expect(authoritativeSessionReads()).toBe(2);
  });

  it("after setActiveOrganization throws, the next getOrgContext still reads the session again", async () => {
    mockSetActiveOrganization.mockImplementation(
      async (options: { body: { organizationId: string } }) => {
        sessionState.activeOrganizationId = options.body.organizationId;
        throw new Error("session write timed out");
      },
    );

    const after = await withRequest(async () => {
      await getOrgContext();
      await getOrgContext();
      const result = await acceptInvitationCommand(INVITATION);
      expect(result).toEqual({
        success: true,
        data: { organizationId: "org-2" },
      });
      expect(authoritativeSessionReads()).toBe(1);
      return getOrgContext();
    });

    expect(after).toMatchObject({ organizationId: "org-2" });
    expect(authoritativeSessionReads()).toBe(2);
  });

  it("a context read while the organization is being switched does not outlive the switch", async () => {
    mockSetActiveOrganization.mockImplementation(
      async (options: { body: { organizationId: string } }) => {
        await getOrgContext();
        sessionState.activeOrganizationId = options.body.organizationId;
        return { id: options.body.organizationId };
      },
    );

    const after = await withRequest(async () => {
      await getOrgContext();
      await getOrgContext();
      expect(authoritativeSessionReads()).toBe(1);
      await acceptInvitationCommand(INVITATION);
      return getOrgContext();
    });

    expect(after).toMatchObject({ organizationId: "org-2" });
  });

  it.each([
    ["null", null],
    ["an empty object", {}],
    ["an invitation without organizationId", { invitation: { id: "inv-1" } }],
  ])(
    "when acceptInvitation resolves with %s, the result is accept-failed and the next getOrgContext reads the session again",
    async (_label, accepted) => {
      mockAcceptInvitation.mockImplementation(async () => {
        sessionState.activeOrganizationId = "org-2";
        return accepted;
      });

      const after = await withRequest(async () => {
        await getOrgContext();
        await getOrgContext();
        const result = await acceptInvitationCommand(INVITATION);
        expect(result).toEqual(ACCEPT_FAILED_EN);
        expect(authoritativeSessionReads()).toBe(1);
        return getOrgContext();
      });

      expect(after).toMatchObject({
        userId: "user-1",
        organizationId: "org-2",
      });
      expect(authoritativeSessionReads()).toBe(2);
      expect(mockSetActiveOrganization).not.toHaveBeenCalled();
    },
  );

  it("a context read inside setActiveOrganization that then throws does not outlive the write", async () => {
    mockSetActiveOrganization.mockImplementation(async () => {
      await getOrgContext();
      sessionState.activeOrganizationId = "org-2";
      throw new Error("session write timed out");
    });

    const after = await withRequest(async () => {
      await getOrgContext();
      const result = await acceptInvitationCommand(INVITATION);
      expect(result).toEqual({
        success: true,
        data: { organizationId: "org-2" },
      });
      return getOrgContext();
    });

    expect(after).toMatchObject({ organizationId: "org-2" });
  });

  it.each([
    ["a plain error", new Error("write failed"), ACCEPT_FAILED_EN],
    [
      "an APIError",
      new APIError("BAD_REQUEST", { message: "INVALID" }),
      INVALID_EN,
    ],
  ])(
    "a context read inside acceptInvitation that then throws %s does not outlive the write",
    async (_label, thrown, expected) => {
      mockAcceptInvitation.mockImplementation(async () => {
        await getOrgContext();
        sessionState.activeOrganizationId = "org-2";
        throw thrown;
      });

      const after = await withRequest(async () => {
        await getOrgContext();
        const result = await acceptInvitationCommand(INVITATION);
        expect(result).toEqual(expected);
        return getOrgContext();
      });

      expect(after).toMatchObject({ organizationId: "org-2" });
      expect(mockSetActiveOrganization).not.toHaveBeenCalled();
    },
  );
});
