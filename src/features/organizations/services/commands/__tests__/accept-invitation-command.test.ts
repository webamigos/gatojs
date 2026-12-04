import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetSession,
  mockAcceptInvitation,
  mockSetActiveOrganization,
  mockLogger,
  requestHeaders,
} = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockAcceptInvitation: vi.fn(),
  mockSetActiveOrganization: vi.fn(),
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  requestHeaders: new Headers({ cookie: "session=abc" }),
}));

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
  headers: vi.fn(async () => requestHeaders),
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));

import { acceptInvitationCommand } from "../accept-invitation-command";

const INVALID = { success: false, error: "Nieprawidłowe zaproszenie" };
const SIGN_IN_REQUIRED = {
  success: false,
  error: "Zaloguj się, aby przyjąć zaproszenie",
};
const ACCEPT_FAILED = {
  success: false,
  error: "Nie udało się przyjąć zaproszenia",
};

function loggedText(calls: unknown[][]): string {
  return JSON.stringify(calls, (_key, value) =>
    value instanceof Error ? { message: value.message } : value,
  );
}

function allAuthCalls(): number {
  return (
    mockGetSession.mock.calls.length +
    mockAcceptInvitation.mock.calls.length +
    mockSetActiveOrganization.mock.calls.length
  );
}

describe("acceptInvitationCommand", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSession.mockResolvedValue({
      user: { id: "user-1", email: "invitee@example.com" },
      session: { id: "session-1" },
    });
    mockAcceptInvitation.mockResolvedValue({
      invitation: { id: "inv-1", organizationId: "org-1" },
      member: { id: "member-1", organizationId: "org-1" },
    });
    mockSetActiveOrganization.mockResolvedValue({ id: "org-1" });
  });

  describe("input validation", () => {
    it.each([
      ["an empty object", {}],
      ["an empty id", { invitationId: "" }],
      ["a numeric id", { invitationId: 5 }],
      ["an id of 129 characters", { invitationId: "x".repeat(129) }],
      ["null", null],
      ["undefined", undefined],
      ["a bare string", "inv-1"],
    ])("rejects %s without any auth call", async (_label, input) => {
      const result = await acceptInvitationCommand(input);

      expect(result).toEqual(INVALID);
      expect(allAuthCalls()).toBe(0);
    });

    it("accepts an id of exactly 128 characters", async () => {
      const result = await acceptInvitationCommand({
        invitationId: "x".repeat(128),
      });

      expect(result.success).toBe(true);
      expect(mockAcceptInvitation).toHaveBeenCalledTimes(1);
    });
  });

  describe("session check", () => {
    it.each([
      ["null", null],
      ["an object without a user", { session: { id: "s" } }],
      ["an object with a null user", { user: null, session: null }],
    ])(
      "returns the sign-in message when the session is %s and never accepts",
      async (_label, session) => {
        mockGetSession.mockResolvedValue(session);

        const result = await acceptInvitationCommand({
          invitationId: "inv-1",
        });

        expect(result).toEqual(SIGN_IN_REQUIRED);
        expect(mockAcceptInvitation).not.toHaveBeenCalled();
        expect(mockSetActiveOrganization).not.toHaveBeenCalled();
      },
    );

    it("returns the generic failure, logs once and never accepts when the session lookup rejects", async () => {
      const failure = new Error("session store down");
      mockGetSession.mockRejectedValue(failure);

      const result = await acceptInvitationCommand({ invitationId: "inv-1" });

      expect(result).toEqual(ACCEPT_FAILED);
      expect(mockAcceptInvitation).not.toHaveBeenCalled();
      expect(mockSetActiveOrganization).not.toHaveBeenCalled();
      expect(mockLogger.error).toHaveBeenCalledTimes(1);
      expect(mockLogger.error).toHaveBeenCalledWith(
        "[ORG] Failed to read the session for an invitation",
        { err: failure },
      );
      expect(mockLogger.warn).not.toHaveBeenCalled();
    });

    it("writes no error log when there is simply no signed-in user", async () => {
      mockGetSession.mockResolvedValue(null);

      const result = await acceptInvitationCommand({ invitationId: "inv-1" });

      expect(result).toEqual(SIGN_IN_REQUIRED);
      expect(mockLogger.error).not.toHaveBeenCalled();
      expect(mockLogger.warn).not.toHaveBeenCalled();
    });

    it("reads the session with the request headers", async () => {
      await acceptInvitationCommand({ invitationId: "inv-1" });

      expect(mockGetSession).toHaveBeenCalledTimes(1);
      expect(mockGetSession.mock.calls[0]?.[0].headers).toBe(requestHeaders);
    });
  });

  describe("accepting", () => {
    it("accepts once, activates the accepted organization and returns its id", async () => {
      const result = await acceptInvitationCommand({ invitationId: "inv-1" });

      expect(result).toEqual({
        success: true,
        data: { organizationId: "org-1" },
      });
      expect(mockAcceptInvitation).toHaveBeenCalledTimes(1);
      expect(mockAcceptInvitation).toHaveBeenCalledWith({
        headers: requestHeaders,
        body: { invitationId: "inv-1" },
      });
      expect(mockSetActiveOrganization).toHaveBeenCalledTimes(1);
      expect(mockSetActiveOrganization).toHaveBeenCalledWith({
        headers: requestHeaders,
        body: { organizationId: "org-1" },
      });
    });

    it("activates the organization taken from the accept result, not a fixed one", async () => {
      mockAcceptInvitation.mockResolvedValue({
        invitation: { id: "inv-9", organizationId: "org-9" },
        member: { id: "member-9", organizationId: "org-9" },
      });

      const result = await acceptInvitationCommand({ invitationId: "inv-9" });

      expect(result).toEqual({
        success: true,
        data: { organizationId: "org-9" },
      });
      expect(mockSetActiveOrganization).toHaveBeenCalledWith({
        headers: requestHeaders,
        body: { organizationId: "org-9" },
      });
    });

    it("checks the session before accepting and accepts before activating", async () => {
      await acceptInvitationCommand({ invitationId: "inv-1" });

      const sessionOrder = mockGetSession.mock.invocationCallOrder[0] ?? 0;
      const acceptOrder = mockAcceptInvitation.mock.invocationCallOrder[0] ?? 0;
      const activateOrder =
        mockSetActiveOrganization.mock.invocationCallOrder[0] ?? 0;
      expect(sessionOrder).toBeGreaterThan(0);
      expect(acceptOrder).toBeGreaterThan(sessionOrder);
      expect(activateOrder).toBeGreaterThan(acceptOrder);
    });

    it("fails with the generic message and does not activate when accepting rejects", async () => {
      mockAcceptInvitation.mockRejectedValue(new Error("INVITATION_EXPIRED"));

      const result = await acceptInvitationCommand({ invitationId: "inv-1" });

      expect(result).toEqual(ACCEPT_FAILED);
      expect(mockSetActiveOrganization).not.toHaveBeenCalled();
    });

    it.each([
      ["null", null],
      ["undefined", undefined],
      ["an empty object", {}],
      [
        "an invitation without an organization id",
        { invitation: { id: "inv-1" } },
      ],
      [
        "an empty organization id",
        { invitation: { id: "inv-1", organizationId: "" } },
      ],
    ])(
      "fails with the generic message and never activates when accepting resolves with %s",
      async (_label, accepted) => {
        mockAcceptInvitation.mockResolvedValue(accepted);

        const result = await acceptInvitationCommand({
          invitationId: "inv-1",
        });

        expect(result).toEqual({
          success: false,
          error: "Nie udało się przyjąć zaproszenia",
        });
        expect(result.data).toBeUndefined();
        expect(mockSetActiveOrganization).not.toHaveBeenCalled();
        expect(mockLogger.warn).not.toHaveBeenCalled();
        expect(mockLogger.error).not.toHaveBeenCalled();
      },
    );

    it("logs one warning carrying the invitation id when accepting rejects", async () => {
      mockAcceptInvitation.mockRejectedValue(new Error("INVITATION_EXPIRED"));

      await acceptInvitationCommand({ invitationId: "inv-1" });

      expect(mockLogger.warn).toHaveBeenCalledTimes(1);
      expect(loggedText(mockLogger.warn.mock.calls)).toContain("inv-1");
      expect(mockLogger.error).not.toHaveBeenCalled();
    });

    it("logs the rejected accept with the exact message, invitation id and error", async () => {
      const failure = new Error("INVITATION_EXPIRED");
      mockAcceptInvitation.mockRejectedValue(failure);

      await acceptInvitationCommand({ invitationId: "inv-1" });

      expect(mockLogger.warn).toHaveBeenCalledTimes(1);
      expect(mockLogger.warn).toHaveBeenCalledWith(
        "[ORG] Failed to accept invitation",
        { invitationId: "inv-1", err: failure },
      );
    });

    it("logs the rejected activation with the exact message, organization id and error", async () => {
      const failure = new Error("session store down");
      mockSetActiveOrganization.mockRejectedValue(failure);

      await acceptInvitationCommand({ invitationId: "inv-1" });

      expect(mockLogger.error).toHaveBeenCalledTimes(1);
      expect(mockLogger.error).toHaveBeenCalledWith(
        "[ORG] Failed to set active organization",
        { organizationId: "org-1", err: failure },
      );
    });

    it("still succeeds and logs one error when activating the organization rejects", async () => {
      mockSetActiveOrganization.mockRejectedValue(
        new Error("session store down"),
      );

      const result = await acceptInvitationCommand({ invitationId: "inv-1" });

      expect(result).toEqual({
        success: true,
        data: { organizationId: "org-1" },
      });
      expect(mockSetActiveOrganization).toHaveBeenCalledTimes(1);
      expect(mockLogger.error).toHaveBeenCalledTimes(1);
      expect(mockLogger.warn).not.toHaveBeenCalled();
    });

    it("does not log anything on the happy path", async () => {
      await acceptInvitationCommand({ invitationId: "inv-1" });

      expect(mockLogger.warn).not.toHaveBeenCalled();
      expect(mockLogger.error).not.toHaveBeenCalled();
    });

    it("accepts again on a second call (the command itself keeps no state)", async () => {
      await acceptInvitationCommand({ invitationId: "inv-1" });
      mockAcceptInvitation.mockRejectedValueOnce(new Error("ALREADY_ACCEPTED"));

      const second = await acceptInvitationCommand({ invitationId: "inv-1" });

      expect(second).toEqual(ACCEPT_FAILED);
      expect(mockAcceptInvitation).toHaveBeenCalledTimes(2);
      expect(mockSetActiveOrganization).toHaveBeenCalledTimes(1);
    });
  });
});
