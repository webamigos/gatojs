// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  AUTH_ERROR_MESSAGE_KEYS,
  authErrorMessageKey,
  type AuthErrorLike,
} from "../error-messages";

const repoRoot = path.resolve(import.meta.dirname, "../../../../..");

function readJson(relative: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(repoRoot, relative), "utf8"));
}

function messagesFor(locale: string): Record<string, unknown> {
  return {
    ...readJson(`src/app/messages/${locale}.json`),
    auth: readJson(`src/features/auth/i18n/${locale}.json`),
  };
}

function resolve(messages: Record<string, unknown>, key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>(
      (node, segment) =>
        typeof node === "object" && node !== null
          ? (node as Record<string, unknown>)[segment]
          : undefined,
      messages,
    );
}

const EXPECTED: ReadonlyArray<readonly [string, string]> = [
  ["SIGNUP_DISABLED", "core.auth-errors.signup-disabled"],
  ["SIGNUP_HANDLER_FAILED", "core.auth-errors.signup-handler-failed"],
  ["INVITATION_INVALID", "core.auth-errors.invitation-invalid"],
  ["APP_NOT_CONFIGURED", "core.auth-errors.app-not-configured"],
  [
    "ORGANIZATION_ADMIN_REQUIRED",
    "core.auth-errors.organization-admin-required",
  ],
  ["SESSION_EXPIRED", "core.errors.session-expired"],
  ["IMPERSONATION_BLOCKED", "core.errors.impersonation-blocked"],
  ["BANNED_USER", "auth.error-suspended"],
  ["INVALID_ORGANIZATION_ROLE", "core.auth-errors.invalid-role"],
  ["ROLE_NOT_ASSIGNABLE", "core.auth-errors.role-not-assignable"],
  ["USER_ALREADY_EXISTS", "core.auth-errors.user-already-exists"],
  [
    "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
    "core.auth-errors.user-already-exists",
  ],
  ["PASSWORD_TOO_SHORT", "auth.error-password-too-short"],
  ["PASSWORD_TOO_LONG", "core.auth-errors.password-too-long"],
  ["INVALID_EMAIL", "auth.error-invalid-email"],
  ["SIGNUP_FIELD_INVALID", "auth.error-signup-field-invalid"],
  ["SIGNUP_CONSENT_OUTDATED", "auth.error-consent-outdated"],
  ["PASSWORD_SIGN_IN_DISABLED", "auth.error-password-sign-in-disabled"],
  ["SECOND_FACTOR_REQUIRED", "auth.error-second-factor"],
  ["TWO_FACTOR_NEEDS_PASSWORD", "auth.error-two-factor-remove-password"],
  ["TWO_FACTOR_EMAIL_NOT_VERIFIED", "auth.error-two-factor-email-not-verified"],
  ["TWO_FACTOR_PASSWORD_MISSING", "auth.two-factor-needs-password"],
  ["INVALID_NAME", "core.auth-errors.invalid-name"],
  ["INVALID_IMAGE", "core.auth-errors.invalid-image"],
  ["ACCOUNT_PAGE_ONLY", "core.auth-errors.account-page-only"],
  [
    "ORGANIZATION_ALREADY_EXISTS",
    "core.auth-errors.organization-already-exists",
  ],
  [
    "ORGANIZATION_SLUG_ALREADY_TAKEN",
    "core.auth-errors.organization-already-exists",
  ],
  [
    "YOU_ARE_NOT_ALLOWED_TO_CREATE_A_NEW_ORGANIZATION",
    "core.auth-errors.organization-create-forbidden",
  ],
  [
    "USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION",
    "core.auth-errors.already-member",
  ],
  [
    "USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION",
    "core.auth-errors.already-invited",
  ],
  [
    "YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION",
    "core.auth-errors.invite-forbidden",
  ],
  ["INVITATION_LIMIT_REACHED", "core.auth-errors.invitation-limit"],
  [
    "ORGANIZATION_MEMBERSHIP_LIMIT_REACHED",
    "core.auth-errors.membership-limit",
  ],
  [
    "YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER",
    "core.auth-errors.member-remove-forbidden",
  ],
  [
    "YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER",
    "core.auth-errors.last-owner",
  ],
];

describe("authErrorMessageKey", () => {
  it.each(EXPECTED)("maps %s to %s", (code, key) => {
    expect(authErrorMessageKey({ code })).toBe(key);
  });

  it.each([
    [{ code: "SOMETHING_NEW" }],
    [{ code: "TWO_FACTOR_NOT_PENDING" }],
    [{}],
    [null],
    [undefined],
    [{ code: "" }],
    [{ code: "signup_disabled" }],
    [{ code: "__proto__" }],
    [{ code: "toString" }],
    [{ code: "constructor" }],
    [{ code: "hasOwnProperty" }],
    [{ code: "valueOf" }],
  ])("returns null for %j", (error) => {
    expect(authErrorMessageKey(error)).toBeNull();
  });

  it.each([
    [{ code: ["SIGNUP_DISABLED"] }],
    [{ code: 42 }],
    [{ code: { toString: () => "SIGNUP_DISABLED" } }],
  ])("returns null for a non-string code %j arriving at runtime", (error) => {
    expect(authErrorMessageKey(error as never)).toBeNull();
  });

  it("has no entry for the admin-access codes", () => {
    for (const code of [
      "SUPERADMIN_GRANT_FORBIDDEN",
      "ADMIN_PANEL_ONLY",
      "IMPERSONATION_FORBIDDEN",
      "SERVICE_ACCOUNT_PROTECTED",
      "ACCOUNT_FORBIDDEN",
    ]) {
      expect(authErrorMessageKey({ code })).toBeNull();
    }
  });

  it("AuthErrorLike carries only a code, never a server message", () => {
    // @ts-expect-error AuthErrorLike has no message field
    const error: AuthErrorLike = { code: "X", message: "y" };

    expect(authErrorMessageKey(error)).toBeNull();
  });

  test.prop([fc.string()])(
    "returns null for any code outside the table",
    (suffix) => {
      expect(authErrorMessageKey({ code: `unknown-${suffix}` })).toBeNull();
    },
  );
});

describe("AUTH_ERROR_MESSAGE_KEYS", () => {
  it("has exactly the codes of the table", () => {
    expect(Object.keys(AUTH_ERROR_MESSAGE_KEYS).sort()).toEqual(
      EXPECTED.map(([code]) => code).sort(),
    );
  });

  it.each(["pl", "en"])("every key resolves to a string in %s", (locale) => {
    const messages = messagesFor(locale);

    for (const key of Object.values(AUTH_ERROR_MESSAGE_KEYS)) {
      expect(typeof resolve(messages, key), `${locale}: ${key}`).toBe("string");
    }
  });

  it.each(EXPECTED)(
    "%s resolves to a non-empty string in both locales",
    (code, key) => {
      expect(AUTH_ERROR_MESSAGE_KEYS[code]).toBe(key);
      for (const locale of ["pl", "en"]) {
        expect(
          String(resolve(messagesFor(locale), key)).length,
          `${locale}: ${key}`,
        ).toBeGreaterThan(0);
      }
    },
  );
});
