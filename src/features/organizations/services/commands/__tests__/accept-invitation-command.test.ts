import { testId } from "@/test/ids";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { APIError } from "better-auth/api";

const {
  mockGetSession,
  mockAcceptInvitation,
  mockSetActiveOrganization,
  mockLogger,
  requestHeaders,
  intlState,
} = vi.hoisted(() => ({
  intlState: {
    locale: "pl" as "pl" | "en",
    failTranslations: false,
    translationCalls: 0,
  },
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
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock(intlState);
});

import { acceptInvitationCommand } from "../accept-invitation-command";

const INVALID = {
  success: false,
  code: "organizations.invitation-invalid",
  error: "Nieprawidłowe zaproszenie",
};
const SIGN_IN_REQUIRED = {
  success: false,
  code: "organizations.sign-in-required",
  error: "Zaloguj się, aby przyjąć zaproszenie",
};
const ACCEPT_FAILED = {
  success: false,
  code: "organizations.accept-failed",
  error: "Nie udało się przyjąć zaproszenia",
};
const INVALID_EN = {
  success: false,
  code: "organizations.invitation-invalid",
  error: "Invalid invitation",
};
const SIGN_IN_REQUIRED_EN = {
  success: false,
  code: "organizations.sign-in-required",
  error: "Sign in to accept the invitation",
};
const ACCEPT_FAILED_EN = {
  success: false,
  code: "organizations.accept-failed",
  error: "Could not accept the invitation",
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
    intlState.locale = "pl";
    intlState.failTranslations = false;
    mockGetSession.mockResolvedValue({
      user: { id: "user-1", email: "invitee@example.com" },
      session: { id: "session-1" },
    });
    mockAcceptInvitation.mockResolvedValue({
      invitation: { id: testId("inv-1"), organizationId: "org-1" },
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
      ["a bare string", testId("inv-1")],
      ["a non-UUID id", { invitationId: "nie-istnieje" }],
      ["a legacy text id", { invitationId: "inv-1" }],
      ["a cuid", { invitationId: "clx0d9k2b0000abcd12345678" }],
    ])("rejects %s without any auth call", async (_label, input) => {
      const result = await acceptInvitationCommand(input);

      expect(result).toEqual(INVALID);
      expect(allAuthCalls()).toBe(0);
    });

    it("passes an upper-case invitation id to better-auth in lower case", async () => {
      await acceptInvitationCommand({
        invitationId: "87590A0B-B019-8FE3-A98A-A0A463001A0D",
      });

      expect(mockAcceptInvitation).toHaveBeenCalledWith(
        expect.objectContaining({
          body: { invitationId: "87590a0b-b019-8fe3-a98a-a0a463001a0d" },
        }),
      );
    });

    it("answers a malformed id in English with the invalid invitation code", async () => {
      intlState.locale = "en";

      const result = await acceptInvitationCommand({
        invitationId: "nie-istnieje",
      });

      expect(result).toEqual(INVALID_EN);
      expect(allAuthCalls()).toBe(0);
    });

    it("accepts a well-formed invitation id", async () => {
      const result = await acceptInvitationCommand({
        invitationId: testId("inv-128"),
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
          invitationId: testId("inv-1"),
        });

        expect(result).toEqual(SIGN_IN_REQUIRED);
        expect(mockAcceptInvitation).not.toHaveBeenCalled();
        expect(mockSetActiveOrganization).not.toHaveBeenCalled();
      },
    );

    it("returns the generic failure, logs once and never accepts when the session lookup rejects", async () => {
      const failure = new Error("session store down");
      mockGetSession.mockRejectedValue(failure);

      const result = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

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

      const result = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

      expect(result).toEqual(SIGN_IN_REQUIRED);
      expect(mockLogger.error).not.toHaveBeenCalled();
      expect(mockLogger.warn).not.toHaveBeenCalled();
    });

    it("reads the session with the request headers", async () => {
      await acceptInvitationCommand({ invitationId: testId("inv-1") });

      expect(mockGetSession).toHaveBeenCalledTimes(1);
      expect(mockGetSession.mock.calls[0]?.[0].headers).toBe(requestHeaders);
    });
  });

  describe("accepting", () => {
    it("accepts once, activates the accepted organization and returns its id", async () => {
      const result = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

      expect(result).toEqual({
        success: true,
        data: { organizationId: "org-1" },
      });
      expect(mockAcceptInvitation).toHaveBeenCalledTimes(1);
      expect(mockAcceptInvitation).toHaveBeenCalledWith({
        headers: requestHeaders,
        body: { invitationId: testId("inv-1") },
      });
      expect(mockSetActiveOrganization).toHaveBeenCalledTimes(1);
      expect(mockSetActiveOrganization).toHaveBeenCalledWith({
        headers: requestHeaders,
        body: { organizationId: "org-1" },
      });
    });

    it("activates the organization taken from the accept result, not a fixed one", async () => {
      mockAcceptInvitation.mockResolvedValue({
        invitation: { id: testId("inv-9"), organizationId: "org-9" },
        member: { id: "member-9", organizationId: "org-9" },
      });

      const result = await acceptInvitationCommand({
        invitationId: testId("inv-9"),
      });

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
      await acceptInvitationCommand({ invitationId: testId("inv-1") });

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

      const result = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

      expect(result).toEqual(ACCEPT_FAILED);
      expect(mockSetActiveOrganization).not.toHaveBeenCalled();
    });

    it.each([
      ["null", null],
      ["undefined", undefined],
      ["an empty object", {}],
      [
        "an invitation without an organization id",
        { invitation: { id: testId("inv-1") } },
      ],
      [
        "an empty organization id",
        { invitation: { id: testId("inv-1"), organizationId: "" } },
      ],
    ])(
      "fails with the generic message and never activates when accepting resolves with %s",
      async (_label, accepted) => {
        mockAcceptInvitation.mockResolvedValue(accepted);

        const result = await acceptInvitationCommand({
          invitationId: testId("inv-1"),
        });

        expect(result).toEqual(ACCEPT_FAILED);
        expect(result.data).toBeUndefined();
        expect(mockSetActiveOrganization).not.toHaveBeenCalled();
        expect(mockLogger.warn).not.toHaveBeenCalled();
        expect(mockLogger.error).not.toHaveBeenCalled();
      },
    );

    it("logs one warning without the invitation id when accepting rejects", async () => {
      mockAcceptInvitation.mockRejectedValue(new Error("INVITATION_EXPIRED"));

      await acceptInvitationCommand({ invitationId: testId("inv-secret-1") });

      expect(mockLogger.warn).toHaveBeenCalledTimes(1);
      expect(loggedText(mockLogger.warn.mock.calls)).not.toContain(
        testId("inv-secret-1"),
      );
      expect(mockLogger.error).not.toHaveBeenCalled();
    });

    it("logs the rejected accept with the exact message, user id and error", async () => {
      const failure = new Error("INVITATION_EXPIRED");
      mockAcceptInvitation.mockRejectedValue(failure);

      await acceptInvitationCommand({ invitationId: testId("inv-1") });

      expect(mockLogger.warn).toHaveBeenCalledTimes(1);
      expect(mockLogger.warn).toHaveBeenCalledWith(
        "[ORG] Failed to accept invitation",
        { userId: "user-1", err: failure },
      );
    });

    it("answers an APIError rejection as an invalid invitation and logs no invitation id", async () => {
      const failure = new APIError("BAD_REQUEST", { message: "INVALID" });
      mockAcceptInvitation.mockRejectedValue(failure);

      const result = await acceptInvitationCommand({
        invitationId: testId("inv-secret-1"),
      });

      expect(result).toMatchObject({
        success: false,
        code: "organizations.invitation-invalid",
      });
      expect(mockLogger.warn).toHaveBeenCalledWith(
        "[ORG] Failed to accept invitation",
        { userId: "user-1", err: failure },
      );
      expect(loggedText(mockLogger.warn.mock.calls)).not.toContain(
        testId("inv-secret-1"),
      );
    });

    it("asks to sign in again when better-auth refuses with SESSION_EXPIRED", async () => {
      mockAcceptInvitation.mockRejectedValue(
        new APIError("UNAUTHORIZED", {
          code: "SESSION_EXPIRED",
          message: "Session expired",
        }),
      );

      const result = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

      expect(result).toEqual(SIGN_IN_REQUIRED);
      expect(mockSetActiveOrganization).not.toHaveBeenCalled();
    });

    it.each([
      [
        "another code",
        new APIError("FORBIDDEN", {
          code: "INVITATION_INVALID",
          message: "The invitation is invalid or has expired",
        }),
      ],
      ["no code", new APIError("UNAUTHORIZED", { message: "Unauthorized" })],
      ["no body", new APIError("BAD_REQUEST")],
    ])(
      "answers a better-auth error with %s as an invalid invitation",
      async (_label, failure) => {
        mockAcceptInvitation.mockRejectedValue(failure);

        const result = await acceptInvitationCommand({
          invitationId: testId("inv-1"),
        });

        expect(result).toEqual(INVALID);
        expect(mockSetActiveOrganization).not.toHaveBeenCalled();
      },
    );

    it("logs the rejected activation with the exact message, organization id, user id and error", async () => {
      const failure = new Error("session store down");
      mockSetActiveOrganization.mockRejectedValue(failure);

      await acceptInvitationCommand({ invitationId: testId("inv-1") });

      expect(mockLogger.error).toHaveBeenCalledTimes(1);
      expect(mockLogger.error).toHaveBeenCalledWith(
        "[ORG] Failed to set active organization",
        { organizationId: "org-1", userId: "user-1", err: failure },
      );
    });

    it("still succeeds and logs one error when activating the organization rejects", async () => {
      mockSetActiveOrganization.mockRejectedValue(
        new Error("session store down"),
      );

      const result = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

      expect(result).toEqual({
        success: true,
        data: { organizationId: "org-1" },
      });
      expect(mockSetActiveOrganization).toHaveBeenCalledTimes(1);
      expect(mockLogger.error).toHaveBeenCalledTimes(1);
      expect(mockLogger.warn).not.toHaveBeenCalled();
    });

    it("does not log anything on the happy path", async () => {
      await acceptInvitationCommand({ invitationId: testId("inv-1") });

      expect(mockLogger.warn).not.toHaveBeenCalled();
      expect(mockLogger.error).not.toHaveBeenCalled();
    });

    it("accepts again on a second call (the command itself keeps no state)", async () => {
      await acceptInvitationCommand({ invitationId: testId("inv-1") });
      mockAcceptInvitation.mockRejectedValueOnce(new Error("ALREADY_ACCEPTED"));

      const second = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

      expect(second).toEqual(ACCEPT_FAILED);
      expect(mockAcceptInvitation).toHaveBeenCalledTimes(2);
      expect(mockSetActiveOrganization).toHaveBeenCalledTimes(1);
    });
  });

  describe("codes and locale", () => {
    beforeEach(() => {
      intlState.locale = "en";
    });

    it("an unknown id gets the invalid invitation code and English text", async () => {
      const result = await acceptInvitationCommand({ invitationId: "" });

      expect(result).toEqual(INVALID_EN);
    });

    it("no session gets the sign-in code and English text", async () => {
      mockGetSession.mockResolvedValue(null);

      const result = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

      expect(result).toEqual(SIGN_IN_REQUIRED_EN);
    });

    it("an unreadable session gets the accept-failed code and English text", async () => {
      mockGetSession.mockRejectedValue(new Error("session store down"));

      const result = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

      expect(result).toEqual(ACCEPT_FAILED_EN);
    });

    it("a thrown database error gets the accept-failed code, not the invalid invitation one", async () => {
      mockAcceptInvitation.mockRejectedValue(new Error("write failed"));

      const result = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

      expect(result).toEqual(ACCEPT_FAILED_EN);
      expect(mockSetActiveOrganization).not.toHaveBeenCalled();
    });

    it("an invitation addressed to another email gets the invalid invitation code and no data", async () => {
      mockAcceptInvitation.mockRejectedValue(
        APIError.from("FORBIDDEN", {
          code: "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION",
          message: "You are not the recipient of the invitation",
        }),
      );

      const result = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

      expect(result).toEqual(INVALID_EN);
      expect(result.data).toBeUndefined();
      expect(mockSetActiveOrganization).not.toHaveBeenCalled();
    });

    it("an expired or missing invitation gets the invalid invitation code", async () => {
      mockAcceptInvitation.mockRejectedValue(
        APIError.from("BAD_REQUEST", {
          code: "INVITATION_NOT_FOUND",
          message: "Invitation not found",
        }),
      );

      const result = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

      expect(result).toEqual(INVALID_EN);
      expect(mockSetActiveOrganization).not.toHaveBeenCalled();
    });

    it("the Polish text of an expired invitation is the invalid invitation text", async () => {
      intlState.locale = "pl";
      mockAcceptInvitation.mockRejectedValue(
        APIError.from("BAD_REQUEST", {
          code: "INVITATION_NOT_FOUND",
          message: "Invitation not found",
        }),
      );

      const result = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

      expect(result).toEqual(INVALID);
    });

    it("the result of a rejected accept never exposes the better-auth message", async () => {
      mockAcceptInvitation.mockRejectedValue(
        APIError.from("FORBIDDEN", {
          code: "YOU_ARE_NOT_THE_RECIPIENT_OF_THE_INVITATION",
          message: "You are not the recipient of the invitation",
        }),
      );

      const result = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

      expect(JSON.stringify(result)).not.toContain("recipient");
    });

    it("when translations are unavailable the result carries the code as its text", async () => {
      intlState.failTranslations = true;
      mockGetSession.mockResolvedValue(null);

      const result = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

      expect(result).toEqual({
        success: false,
        code: "organizations.sign-in-required",
        error: "organizations.sign-in-required",
      });
    });

    it("a successful accept returns no code and no error", async () => {
      const result = await acceptInvitationCommand({
        invitationId: testId("inv-1"),
      });

      expect(result).toEqual({
        success: true,
        data: { organizationId: "org-1" },
      });
    });
  });
});
