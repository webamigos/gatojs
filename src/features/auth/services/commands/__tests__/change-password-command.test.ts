import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockAuthApi, mockLogger, intlState } = vi.hoisted(() => ({
  intlState: {
    locale: "pl" as "pl" | "en",
    failTranslations: false,
    translationCalls: 0,
  },
  mockAuthApi: {
    getSession: vi.fn(),
    changePassword: vi.fn(),
  },
  mockLogger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/shared/lib/auth", () => ({ auth: { api: mockAuthApi } }));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock(intlState);
});
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));

import { changePasswordCommand } from "../change-password-command";

const SESSION = { session: { id: "session-1" }, user: { id: "user-1" } };

beforeEach(() => {
  vi.clearAllMocks();
  intlState.locale = "pl";
  intlState.failTranslations = false;
  mockAuthApi.getSession.mockResolvedValue(SESSION);
  mockAuthApi.changePassword.mockResolvedValue({});
});

describe("changePasswordCommand", () => {
  it("returns success when the password change succeeds", async () => {
    const result = await changePasswordCommand("old-pass", "new-pass");

    expect(result).toEqual({ success: true });
    expect(mockAuthApi.changePassword).toHaveBeenCalledWith(
      expect.objectContaining({
        body: {
          currentPassword: "old-pass",
          newPassword: "new-pass",
          revokeOtherSessions: false,
        },
      }),
    );
  });

  it("returns an error without calling changePassword when the session expired", async () => {
    mockAuthApi.getSession.mockResolvedValue(null);

    const result = await changePasswordCommand("old-pass", "new-pass");

    expect(result).toEqual({
      success: false,
      code: "core.session-expired",
      error: "Sesja wygasła. Zaloguj się ponownie.",
    });
    expect(mockAuthApi.changePassword).not.toHaveBeenCalled();
  });

  it("returns a generic error when changePassword throws (e.g. wrong current password)", async () => {
    mockAuthApi.changePassword.mockRejectedValue(new Error("Invalid password"));

    const result = await changePasswordCommand("wrong-pass", "new-pass");

    expect(result).toEqual({
      success: false,
      code: "auth.password-change-failed",
      error: "Nie udało się zmienić hasła. Sprawdź aktualne hasło.",
    });
  });

  it("logs an unexpected changePassword failure via logger instead of swallowing it silently", async () => {
    mockAuthApi.changePassword.mockRejectedValue(
      new Error("better-auth: unexpected database error"),
    );

    await changePasswordCommand("old-pass", "new-pass");

    expect(mockLogger.error).toHaveBeenCalledWith(
      "auth.password-change-failed",
      {
        err: expect.objectContaining({
          message: expect.stringContaining("unexpected database error"),
        }),
      },
    );
  });

  it("a wrong current password in the English locale gets the code and English text", async () => {
    intlState.locale = "en";
    mockAuthApi.changePassword.mockRejectedValue(new Error("Invalid password"));

    const result = await changePasswordCommand("wrong-pass", "new-pass");

    expect(result).toEqual({
      success: false,
      code: "auth.password-change-failed",
      error: "Could not change the password. Check your current password.",
    });
  });

  it("no session in the English locale gets the core session-expired code and English text", async () => {
    intlState.locale = "en";
    mockAuthApi.getSession.mockResolvedValue(null);

    const result = await changePasswordCommand("old-pass", "new-pass");

    expect(result).toEqual({
      success: false,
      code: "core.session-expired",
      error: "Your session has expired. Sign in again.",
    });
    expect(mockAuthApi.changePassword).not.toHaveBeenCalled();
  });

  it("a failing session lookup gets the password-change-failed code and never changes the password", async () => {
    mockAuthApi.getSession.mockRejectedValue(new Error("auth down"));

    const result = await changePasswordCommand("old-pass", "new-pass");

    expect(result).toMatchObject({
      success: false,
      code: "auth.password-change-failed",
    });
    expect(mockAuthApi.changePassword).not.toHaveBeenCalled();
  });

  it("when translations are unavailable the result carries the code as its text", async () => {
    intlState.failTranslations = true;
    mockAuthApi.changePassword.mockRejectedValue(new Error("Invalid password"));

    const result = await changePasswordCommand("wrong-pass", "new-pass");

    expect(result).toEqual({
      success: false,
      code: "auth.password-change-failed",
      error: "auth.password-change-failed",
    });
  });
});
