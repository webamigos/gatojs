import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACCOUNT_ACTION_MESSAGES,
  USERS_MESSAGE_KEYS,
  invalidInputKey,
  isUsersMessageKey,
} from "../user-suspension.messages";

function readLocale(locale: "pl" | "en"): Record<string, unknown> {
  return JSON.parse(
    readFileSync(join(__dirname, "..", "..", "i18n", `${locale}.json`), "utf8"),
  ) as Record<string, unknown>;
}

const pl = readLocale("pl");
const en = readLocale("en");

const table: [string, string, string][] = [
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
];

describe("USERS_MESSAGE_KEYS", () => {
  it("has exactly the fourteen keys of the message table", () => {
    expect([...USERS_MESSAGE_KEYS].sort()).toEqual([
      "error-already-suspended",
      "error-ban-failed",
      "error-denied",
      "error-impersonating",
      "error-invalid-input",
      "error-not-suspended",
      "error-reason-required",
      "error-reason-too-long",
      "error-revoke-failed",
      "error-self",
      "error-send-reset-failed",
      "error-superadmin-target",
      "error-unban-failed",
      "error-user-not-found",
    ]);
  });
});

describe("users i18n files", () => {
  it.each(table)("has the Polish text of %s", (key, polish) => {
    expect(pl[key]).toBe(polish);
  });

  it.each(table)("has the English text of %s", (key, _polish, english) => {
    expect(en[key]).toBe(english);
  });

  it("has the same error keys in both locale files", () => {
    const errorKeys = (locale: Record<string, unknown>) =>
      Object.keys(locale)
        .filter((key) => key.startsWith("error-"))
        .sort();
    expect(errorKeys(pl)).toEqual(errorKeys(en));
    expect(errorKeys(pl)).toEqual(
      expect.arrayContaining([...USERS_MESSAGE_KEYS]),
    );
  });
});

describe("isUsersMessageKey", () => {
  it("accepts a known key", () => {
    expect(isUsersMessageKey("error-self")).toBe(true);
  });

  it("rejects the Polish service mode message", () => {
    expect(isUsersMessageKey("Potwierdź zmianę w trybie serwisowym")).toBe(
      false,
    );
  });

  it("rejects an empty string", () => {
    expect(isUsersMessageKey("")).toBe(false);
  });

  it("rejects an inherited object property name", () => {
    expect(isUsersMessageKey("toString")).toBe(false);
  });

  it("rejects an unknown error key", () => {
    expect(isUsersMessageKey("error-unknown")).toBe(false);
  });
});

describe("ACCOUNT_ACTION_MESSAGES", () => {
  it("maps exactly the seven refusals to their keys", () => {
    expect(ACCOUNT_ACTION_MESSAGES).toEqual({
      impersonating: "error-impersonating",
      denied: "error-denied",
      notFound: "error-user-not-found",
      self: "error-self",
      superadminTarget: "error-superadmin-target",
      alreadySuspended: "error-already-suspended",
      notSuspended: "error-not-suspended",
    });
  });
});

describe("invalidInputKey", () => {
  it("falls back to error-invalid-input when there are no issues, without throwing", () => {
    expect(invalidInputKey({ issues: [] })).toBe("error-invalid-input");
  });

  it("returns the first issue message when it is a key", () => {
    expect(
      invalidInputKey({
        issues: [{ message: "error-reason-required" }, { message: "x" }],
      }),
    ).toBe("error-reason-required");
  });

  it("falls back when the first message is not a key, even if a later one is", () => {
    expect(
      invalidInputKey({
        issues: [{ message: "Invalid input" }, { message: "error-self" }],
      }),
    ).toBe("error-invalid-input");
  });

  it("falls back for an empty message", () => {
    expect(invalidInputKey({ issues: [{ message: "" }] })).toBe(
      "error-invalid-input",
    );
  });
});
