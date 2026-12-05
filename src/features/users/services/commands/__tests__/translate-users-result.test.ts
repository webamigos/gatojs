import { beforeEach, describe, expect, it, vi } from "vitest";
import { test as propTest, fc } from "@fast-check/vitest";

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("./users-translations-double")).nextIntlServerDouble,
);

import { translateUsersResult } from "../translate-users-result";
import {
  translationCalls,
  translationState,
} from "./users-translations-double";

const MESSAGES = [
  [
    "error-ban-failed",
    "Nie udało się zawiesić konta",
    "Could not suspend the account",
  ],
  [
    "error-unban-failed",
    "Nie udało się odwiesić konta",
    "Could not restore the account",
  ],
  [
    "error-send-reset-failed",
    "Nie udało się wysłać linku do resetu hasła",
    "Could not send the password reset link",
  ],
  [
    "error-revoke-failed",
    "Nie udało się unieważnić sesji",
    "Could not revoke the sessions",
  ],
  ["error-denied", "Brak uprawnień", "You do not have permission"],
  ["error-invalid-input", "Nieprawidłowe dane", "Invalid data"],
  [
    "error-reason-required",
    "Podaj powód zawieszenia",
    "Enter a reason for the suspension",
  ],
  [
    "error-reason-too-long",
    "Powód może mieć najwyżej 500 znaków",
    "The reason can have at most 500 characters",
  ],
  [
    "error-impersonating",
    "Zakończ podszywanie się, aby zarządzać kontami",
    "End impersonation to manage accounts",
  ],
  ["error-user-not-found", "Nie znaleziono użytkownika", "User not found"],
  [
    "error-self",
    "Nie możesz wykonać tej akcji na własnym koncie",
    "You cannot do this to your own account",
  ],
  [
    "error-superadmin-target",
    "Konto serwisowe może zmieniać tylko superadmin",
    "Only a superadmin can change a service account",
  ],
  [
    "error-already-suspended",
    "Konto jest już zawieszone",
    "The account is already suspended",
  ],
  [
    "error-not-suspended",
    "Konto nie jest zawieszone",
    "The account is not suspended",
  ],
] as const;

beforeEach(() => {
  translationState.locale = "pl";
  translationState.reject = false;
  translationCalls.length = 0;
});

describe("translateUsersResult: failures with a message key", () => {
  it.each(MESSAGES)(
    "%s becomes the Polish text under the pl locale",
    async (key, pl) => {
      translationState.locale = "pl";

      const result = await translateUsersResult({ success: false, error: key });

      expect(result).toEqual({ success: false, error: pl });
    },
  );

  it.each(MESSAGES)(
    "%s becomes the English text under the en locale",
    async (key, _pl, en) => {
      translationState.locale = "en";

      const result = await translateUsersResult({ success: false, error: key });

      expect(result).toEqual({ success: false, error: en });
    },
  );

  it("resolves the key in the users namespace only", async () => {
    await translateUsersResult({ success: false, error: "error-self" });

    expect(translationCalls).toEqual(["users"]);
  });

  it("keeps the other fields of the failure result", async () => {
    translationState.locale = "en";

    const result = await translateUsersResult({
      success: false,
      error: "error-self",
      data: { userId: "u1" },
    });

    expect(result).toEqual({
      success: false,
      error: "You cannot do this to your own account",
      data: { userId: "u1" },
    });
  });

  it("does not mutate the result it was given", async () => {
    const original = { success: false, error: "error-self" };

    await translateUsersResult(original);

    expect(original).toEqual({ success: false, error: "error-self" });
  });
});

describe("translateUsersResult: results that are returned as they are", () => {
  it.each(["pl", "en"] as const)(
    "a success result is untouched under %s and needs no translation",
    async (locale) => {
      translationState.locale = locale;
      const success = {
        success: true,
        data: { userId: "u1", banExpires: null },
      };

      const result = await translateUsersResult(success);

      expect(result).toEqual({
        success: true,
        data: { userId: "u1", banExpires: null },
      });
      expect(translationCalls).toEqual([]);
    },
  );

  it("a success result whose data looks like a key is untouched", async () => {
    translationState.locale = "en";

    const result = await translateUsersResult({
      success: true,
      error: "error-self",
    });

    expect(result).toEqual({ success: true, error: "error-self" });
  });

  it.each(["pl", "en"] as const)(
    "the core service mode text is not a key and is untouched under %s",
    async (locale) => {
      translationState.locale = locale;

      const result = await translateUsersResult({
        success: false,
        error: "Potwierdź zmianę w trybie serwisowym",
      });

      expect(result).toEqual({
        success: false,
        error: "Potwierdź zmianę w trybie serwisowym",
      });
    },
  );

  it("a failure without an error text is untouched", async () => {
    const result = await translateUsersResult({ success: false });

    expect(result).toEqual({ success: false });
  });

  it("a key with different letter case is not a key", async () => {
    translationState.locale = "en";

    const result = await translateUsersResult({
      success: false,
      error: "ERROR-SELF",
    });

    expect(result).toEqual({ success: false, error: "ERROR-SELF" });
  });

  propTest.prop([
    fc.string().filter((text) => !MESSAGES.some(([key]) => key === text)),
    fc.constantFrom("pl", "en"),
  ])(
    "any error text that is not a key comes back unchanged",
    async (text, locale) => {
      translationState.locale = locale;

      const result = await translateUsersResult({
        success: false,
        error: text,
      });

      expect(result).toEqual({ success: false, error: text });
    },
  );

  propTest.prop([fc.string(), fc.constantFrom("pl", "en")])(
    "any success result comes back unchanged",
    async (text, locale) => {
      translationState.locale = locale;

      const result = await translateUsersResult({
        success: true,
        data: text,
      });

      expect(result).toEqual({ success: true, data: text });
    },
  );
});

describe("translateUsersResult: a failing translation lookup", () => {
  it("returns the original result with the raw key and does not throw", async () => {
    translationState.reject = true;

    const result = await translateUsersResult({
      success: false,
      error: "error-self",
    });

    expect(result).toEqual({ success: false, error: "error-self" });
  });

  it("writes exactly one logger.error with the message, the key and the thrown error", async () => {
    translationState.reject = true;

    await translateUsersResult({ success: false, error: "error-self" });

    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "[USERS] Failed to translate command result",
      { key: "error-self", err: new Error("translations unavailable") },
    );
  });

  it("writes no error log when nothing needed translating", async () => {
    translationState.reject = true;

    await translateUsersResult({ success: true, data: "x" });
    await translateUsersResult({ success: false, error: "plain text" });

    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("writes no error log when the lookup works", async () => {
    await translateUsersResult({ success: false, error: "error-self" });

    expect(mockLogger.error).not.toHaveBeenCalled();
  });
});
