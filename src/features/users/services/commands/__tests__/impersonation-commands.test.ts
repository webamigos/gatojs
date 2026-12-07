import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetCurrentUser, mockGetImpersonatedByUserId, mockLogger } =
  vi.hoisted(() => ({
    mockGetCurrentUser: vi.fn(),
    mockGetImpersonatedByUserId: vi.fn(),
    mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  }));

vi.mock("@/shared/lib/auth/helpers", () => ({
  getCurrentUser: () => mockGetCurrentUser(),
  getImpersonatedByUserId: () => mockGetImpersonatedByUserId(),
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("./users-translations-double")).nextIntlServerDouble,
);

import {
  logImpersonationStartCommand,
  logImpersonationStopCommand,
} from "../impersonation-commands";
import {
  translationCalls,
  translationState,
} from "./users-translations-double";

describe.each([
  ["start", logImpersonationStartCommand, "started"],
  ["stop", logImpersonationStopCommand, "stopped"],
] as const)("impersonation %s", (_name, command, event) => {
  beforeEach(() => {
    vi.clearAllMocks();
    translationState.locale = "pl";
    translationState.reject = false;
    translationCalls.length = 0;
    mockGetCurrentUser.mockResolvedValue({ id: "user-2" });
  });

  it("nic nie zapisuje, gdy sesja nie jest impersonowana", async () => {
    mockGetImpersonatedByUserId.mockResolvedValue(null);

    const result = await command();

    expect(result).toEqual({ success: true });
    expect(mockLogger.info).not.toHaveBeenCalled();
  });

  it("zapisuje admina i użytkownika docelowego", async () => {
    mockGetImpersonatedByUserId.mockResolvedValue("admin-1");

    const result = await command();

    expect(result).toEqual({ success: true });
    expect(mockLogger.info).toHaveBeenCalledWith(
      `[USERS] Impersonation ${event}`,
      { impersonatorUserId: "admin-1", targetUserId: "user-2" },
    );
  });

  it("zapisuje null jako cel, gdy nie ma bieżącego użytkownika", async () => {
    mockGetImpersonatedByUserId.mockResolvedValue("admin-1");
    mockGetCurrentUser.mockResolvedValue(null);

    await command();

    expect(mockLogger.info).toHaveBeenCalledWith(
      `[USERS] Impersonation ${event}`,
      { impersonatorUserId: "admin-1", targetUserId: null },
    );
  });

  it("zwraca porażkę z kodem i polskim tekstem, gdy odczyt sesji rzuca błąd", async () => {
    mockGetImpersonatedByUserId.mockRejectedValue(new Error("session"));

    const result = await command();

    expect(result).toEqual({
      success: false,
      code: "users.impersonation-log-failed",
      error: "Nie udało się zapisać zdarzenia impersonacji",
    });
  });

  it("returns the failure code and the English text under the en locale", async () => {
    translationState.locale = "en";
    mockGetImpersonatedByUserId.mockRejectedValue(new Error("session"));

    const result = await command();

    expect(result).toEqual({
      success: false,
      code: "users.impersonation-log-failed",
      error: "Could not record the impersonation event",
    });
  });

  it("returns the failure when reading the current user rejects", async () => {
    mockGetImpersonatedByUserId.mockResolvedValue("admin-1");
    mockGetCurrentUser.mockRejectedValue(new Error("db down"));

    const result = await command();

    expect(result).toEqual({
      success: false,
      code: "users.impersonation-log-failed",
      error: "Nie udało się zapisać zdarzenia impersonacji",
    });
  });

  it("returns the code as the text when translations are unavailable, without throwing", async () => {
    translationState.reject = true;
    mockGetImpersonatedByUserId.mockRejectedValue(new Error("session"));

    const result = await command();

    expect(result).toEqual({
      success: false,
      code: "users.impersonation-log-failed",
      error: "users.impersonation-log-failed",
    });
  });

  it("does not translate anything on success", async () => {
    mockGetImpersonatedByUserId.mockResolvedValue("admin-1");

    await command();

    expect(translationCalls).toEqual([]);
  });
});
