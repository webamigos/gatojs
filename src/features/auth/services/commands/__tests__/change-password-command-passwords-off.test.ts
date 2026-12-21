import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockAuthApi, mockLogger, intlState, cookieJar, settings } = vi.hoisted(
  () => ({
    settings: { auth: {} as Record<string, unknown> },
    cookieJar: new Map<string, string>(),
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
  }),
);

vi.mock("@/gato.config", () => ({ default: settings }));
vi.mock("@/shared/lib/auth", () => ({ auth: { api: mockAuthApi } }));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock(intlState);
});
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
  cookies: vi.fn(async () => ({
    set: (name: string, value: string) => {
      cookieJar.set(name, value);
    },
  })),
}));

import { changePasswordCommand } from "../change-password-command";

const SESSION = { session: { id: "session-1" }, user: { id: "user-1" } };
const ROTATED_SESSION_RESPONSE = {
  headers: new Headers({
    "set-cookie":
      "better-auth.session_token=rotated-token.signature; Path=/; Max-Age=604800; HttpOnly; SameSite=Lax",
  }),
  response: { token: "rotated-token", user: { id: "user-1" } },
};

beforeEach(() => {
  vi.clearAllMocks();
  cookieJar.clear();
  settings.auth = { magicLink: true, password: { enabled: false } };
  intlState.locale = "pl";
  intlState.failTranslations = false;
  mockAuthApi.getSession.mockResolvedValue(SESSION);
  mockAuthApi.changePassword.mockResolvedValue(ROTATED_SESSION_RESPONSE);
});

describe("changePasswordCommand with passwords turned off", () => {
  it.each([
    ["pl", "Logowanie hasłem jest wyłączone. Użyj linku do logowania."],
    ["en", "Password sign-in is turned off. Use a sign-in link."],
  ] as const)(
    "refuses a signed-in user in %s without reaching better-auth or setting a cookie",
    async (locale, error) => {
      intlState.locale = locale;

      const result = await changePasswordCommand(
        "Password-123",
        "New-password-123",
      );

      expect(result).toEqual({
        success: false,
        code: "auth.password-sign-in-disabled",
        error,
      });
      expect(mockAuthApi.changePassword).not.toHaveBeenCalled();
      expect(cookieJar.size).toBe(0);
    },
  );

  it("still answers session-expired without a session", async () => {
    mockAuthApi.getSession.mockResolvedValue(null);

    const result = await changePasswordCommand(
      "Password-123",
      "New-password-123",
    );

    expect(result).toEqual({
      success: false,
      code: "core.session-expired",
      error: "Sesja wygasła. Zaloguj się ponownie.",
    });
    expect(mockAuthApi.changePassword).not.toHaveBeenCalled();
  });
});

describe("changePasswordCommand with passwords on", () => {
  it.each([
    ["no auth settings", {}],
    ["magic link on", { magicLink: true }],
    ["passwords stated as on", { password: { enabled: true } }],
  ])("changes the password with %s", async (_label, authSettings) => {
    settings.auth = authSettings;

    const result = await changePasswordCommand(
      "Password-123",
      "New-password-123",
    );

    expect(result).toEqual({ success: true });
    expect(mockAuthApi.changePassword).toHaveBeenCalledTimes(1);
  });
});
