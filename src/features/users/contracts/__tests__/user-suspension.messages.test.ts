import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { USERS_ERROR_CODES, isUsersErrorCode } from "../error-codes";
import {
  ACCOUNT_ACTION_CODES,
  invalidInputCode,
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
    "invite-failed",
    "Nie udało się zaprosić użytkownika",
    "Could not invite the user",
  ],
  [
    "invite-email-exists",
    "Użytkownik z tym adresem już istnieje",
    "A user with this address already exists",
  ],
  [
    "ban-failed",
    "Nie udało się zawiesić konta",
    "Could not suspend the account",
  ],
  [
    "unban-failed",
    "Nie udało się odwiesić konta",
    "Could not restore the account",
  ],
  [
    "send-reset-failed",
    "Nie udało się wysłać linku do resetu hasła",
    "Could not send the password reset link",
  ],
  [
    "revoke-failed",
    "Nie udało się unieważnić sesji",
    "Could not revoke the sessions",
  ],
  [
    "reset-two-factor-failed",
    "Nie udało się zresetować uwierzytelniania dwuskładnikowego",
    "Could not reset two-factor authentication",
  ],
  [
    "two-factor-not-enabled",
    "To konto nie ma włączonego uwierzytelniania dwuskładnikowego",
    "Two-factor authentication is not on for this account",
  ],
  ["reason-required", "Podaj powód", "Enter a reason"],
  [
    "reason-too-long",
    "Powód może mieć najwyżej 500 znaków",
    "The reason can have at most 500 characters",
  ],
  [
    "impersonation-start-failed",
    "Nie udało się zalogować jako ten użytkownik",
    "Could not sign in as this user",
  ],
  [
    "impersonation-no-organization",
    "To konto nie należy do żadnej organizacji, więc nie można się pod nie podszyć",
    "This account has no organization, so you cannot sign in as it",
  ],
  [
    "impersonating",
    "Zakończ podszywanie się, aby zarządzać kontami",
    "End impersonation to manage accounts",
  ],
  ["user-not-found", "Nie znaleziono użytkownika", "User not found"],
  [
    "self",
    "Nie możesz wykonać tej akcji na własnym koncie",
    "You cannot do this to your own account",
  ],
  [
    "superadmin-target",
    "Konto serwisowe może zmieniać tylko superadmin",
    "Only a superadmin can change a service account",
  ],
  [
    "already-suspended",
    "Konto jest już zawieszone",
    "The account is already suspended",
  ],
  [
    "not-suspended",
    "Konto nie jest zawieszone",
    "The account is not suspended",
  ],
  [
    "last-admin",
    "Nie możesz zawiesić, zdegradować ani usunąć ostatniego aktywnego administratora",
    "You cannot suspend, demote or remove the last active administrator",
  ],
  [
    "set-role-failed",
    "Nie udało się zmienić roli",
    "Could not change the role",
  ],
  [
    "remove-failed",
    "Nie udało się usunąć użytkownika",
    "Could not remove the user",
  ],
  [
    "last-owner",
    "Nie możesz usunąć jedynego właściciela organizacji. Przekaż własność lub usuń organizację",
    "You cannot remove the only owner of an organization. Transfer ownership or delete the organization first",
  ],
];

const REMOVED_FLAT_KEYS = [
  "error-ban-failed",
  "error-unban-failed",
  "error-send-reset-failed",
  "error-revoke-failed",
  "error-denied",
  "error-invalid-input",
  "error-reason-required",
  "error-reason-too-long",
  "error-impersonating",
  "error-user-not-found",
  "error-self",
  "error-superadmin-target",
  "error-already-suspended",
  "error-not-suspended",
];

describe("USERS_ERROR_CODES", () => {
  it("has exactly the twenty-six users codes of the message table", () => {
    expect([...USERS_ERROR_CODES].sort()).toEqual([
      "users.already-suspended",
      "users.ban-failed",
      "users.impersonating",
      "users.impersonation-no-organization",
      "users.impersonation-start-failed",
      "users.invite-email-exists",
      "users.invite-failed",
      "users.last-admin",
      "users.last-owner",
      "users.not-a-member",
      "users.not-suspended",
      "users.owner-role-locked",
      "users.reason-required",
      "users.reason-too-long",
      "users.remove-failed",
      "users.reset-two-factor-failed",
      "users.revoke-failed",
      "users.role-not-assignable",
      "users.self",
      "users.send-reset-failed",
      "users.set-organization-role-failed",
      "users.set-role-failed",
      "users.superadmin-target",
      "users.two-factor-not-enabled",
      "users.unban-failed",
      "users.user-not-found",
    ]);
  });
});

describe("users i18n files", () => {
  it.each(table)("has the Polish text of errors.%s", (name, polish) => {
    expect((pl.errors as Record<string, string>)[name]).toBe(polish);
  });

  it.each(table)(
    "has the English text of errors.%s",
    (name, _polish, english) => {
      expect((en.errors as Record<string, string>)[name]).toBe(english);
    },
  );

  it("has the same error names in both locale files, exactly the twenty-six", () => {
    const names = (locale: Record<string, unknown>) =>
      Object.keys(locale.errors as Record<string, string>).sort();
    expect(names(pl)).toEqual(names(en));
    expect(names(pl)).toHaveLength(26);
  });

  it.each(REMOVED_FLAT_KEYS)("no longer has the flat key %s", (key) => {
    expect(pl).not.toHaveProperty(key);
    expect(en).not.toHaveProperty(key);
  });

  it.each(["error-name-required", "error-invalid-email"])(
    "keeps the form key %s",
    (key) => {
      expect(pl).toHaveProperty(key);
      expect(en).toHaveProperty(key);
    },
  );
});

describe("translateUsersResult", () => {
  it("is removed from the users commands", () => {
    expect(
      existsSync(
        join(
          __dirname,
          "..",
          "..",
          "services",
          "commands",
          "translate-users-result.ts",
        ),
      ),
    ).toBe(false);
  });
});

describe("isUsersErrorCode", () => {
  it("accepts a known code", () => {
    expect(isUsersErrorCode("users.self")).toBe(true);
  });

  it("rejects a core code", () => {
    expect(isUsersErrorCode("core.denied")).toBe(false);
  });

  it("rejects an old flat key", () => {
    expect(isUsersErrorCode("error-self")).toBe(false);
  });

  it("rejects the Polish service mode message", () => {
    expect(isUsersErrorCode("Potwierdź zmianę w trybie serwisowym")).toBe(
      false,
    );
  });

  it("rejects an empty string", () => {
    expect(isUsersErrorCode("")).toBe(false);
  });

  it("rejects an inherited object property name", () => {
    expect(isUsersErrorCode("toString")).toBe(false);
  });

  it.each(["users.remove-failed", "users.last-owner"])(
    "accepts the removal code %s",
    (code) => {
      expect(isUsersErrorCode(code)).toBe(true);
    },
  );

  it("accepts the last admin code", () => {
    expect(isUsersErrorCode("users.last-admin")).toBe(true);
  });

  it("rejects the planned flat key of the last admin message", () => {
    expect(isUsersErrorCode("error-last-admin")).toBe(false);
  });

  it("rejects an unknown users code", () => {
    expect(isUsersErrorCode("users.unknown")).toBe(false);
  });
});

describe("ACCOUNT_ACTION_CODES", () => {
  it("maps exactly the nine refusals to their codes", () => {
    expect(ACCOUNT_ACTION_CODES).toEqual({
      impersonating: "users.impersonating",
      denied: "core.denied",
      notFound: "users.user-not-found",
      self: "users.self",
      superadminTarget: "users.superadmin-target",
      alreadySuspended: "users.already-suspended",
      notSuspended: "users.not-suspended",
      lastAdmin: "users.last-admin",
      lastOwner: "users.last-owner",
    });
  });
});

describe("invalidInputCode", () => {
  it("falls back to core.invalid-input when there are no issues, without throwing", () => {
    expect(invalidInputCode({ issues: [] })).toBe("core.invalid-input");
  });

  it("returns the first issue message when it is a code", () => {
    expect(
      invalidInputCode({
        issues: [{ message: "users.reason-required" }, { message: "x" }],
      }),
    ).toBe("users.reason-required");
  });

  it("falls back when the first message is not a code, even if a later one is", () => {
    expect(
      invalidInputCode({
        issues: [{ message: "Invalid input" }, { message: "users.self" }],
      }),
    ).toBe("core.invalid-input");
  });

  it("falls back for an empty message", () => {
    expect(invalidInputCode({ issues: [{ message: "" }] })).toBe(
      "core.invalid-input",
    );
  });

  it("falls back for an old flat key", () => {
    expect(invalidInputCode({ issues: [{ message: "error-self" }] })).toBe(
      "core.invalid-input",
    );
  });
});
