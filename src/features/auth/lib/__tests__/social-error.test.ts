import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { socialErrorMessage } from "../social-error";

const providers = [
  { id: "google", label: "Google" },
  { id: "github", label: "GitHub" },
  { id: "gitlab", label: "GitLab" },
];

function message(...args: [error: unknown, provider?: unknown]) {
  const [error, provider] = args;
  return socialErrorMessage({
    error,
    provider: args.length > 1 ? provider : "google",
    providers,
  });
}

describe("socialErrorMessage", () => {
  it("maps account_not_linked to the linking hint with the configured label", () => {
    expect(message("account_not_linked", "google")).toEqual({
      key: "auth.error-account-not-linked",
      values: { provider: "Google" },
    });
    expect(message("account_not_linked", "gitlab")).toEqual({
      key: "auth.error-account-not-linked",
      values: { provider: "GitLab" },
    });
  });

  it("maps signup_disabled to the sign-up-first text", () => {
    expect(message("signup_disabled")).toEqual({
      key: "auth.error-social-sign-up-first",
    });
  });

  it("maps SIGNUP_DISABLED to the invite-only text", () => {
    expect(message("SIGNUP_DISABLED")).toEqual({
      key: "core.auth-errors.signup-disabled",
    });
  });

  it("maps email_not_found to the missing provider email text", () => {
    expect(message("email_not_found", "github")).toEqual({
      key: "auth.error-provider-no-email",
      values: { provider: "GitHub" },
    });
  });

  it("maps SOCIAL_SIGN_IN_NOT_ALLOWED to the not allowed text", () => {
    expect(message("SOCIAL_SIGN_IN_NOT_ALLOWED", "google")).toEqual({
      key: "auth.error-social-not-allowed",
      values: { provider: "Google" },
    });
  });

  it("maps SIGNUP_HANDLER_FAILED to the failed sign-up text whatever the provider", () => {
    expect(message("SIGNUP_HANDLER_FAILED", "github")).toEqual({
      key: "core.auth-errors.signup-handler-failed",
    });
    expect(message("SIGNUP_HANDLER_FAILED", undefined)).toEqual({
      key: "core.auth-errors.signup-handler-failed",
    });
  });

  it("maps SECOND_FACTOR_REQUIRED to the password and code text whatever the provider", () => {
    expect(message("SECOND_FACTOR_REQUIRED", "google")).toEqual({
      key: "auth.error-second-factor",
    });
    expect(message("SECOND_FACTOR_REQUIRED", undefined)).toEqual({
      key: "auth.error-second-factor",
    });
  });

  it("maps IMPERSONATION_BLOCKED to the impersonation text", () => {
    expect(message("IMPERSONATION_BLOCKED", "github")).toEqual({
      key: "auth.error-social-impersonating",
      values: { provider: "GitHub" },
    });
  });

  it("maps email_not_verified to the confirm email text", () => {
    expect(message("email_not_verified")).toEqual({
      key: "auth.error-email-not-verified",
    });
  });

  it("shows nothing for a cancelled consent", () => {
    expect(message("access_denied")).toBeNull();
  });

  it("shows nothing when there is no error", () => {
    expect(message(undefined)).toBeNull();
  });

  it.each([
    "weird",
    "BANNED_USER",
    "email_does_not_match",
    "ACCOUNT_NOT_LINKED",
  ])("maps the unmapped code %s to the generic text", (code) => {
    expect(message(code)).toEqual({ key: "auth.error-social-generic" });
  });

  it.each([
    "evil",
    "Google",
    "GOOGLE",
    "__proto__",
    "constructor",
    "",
    " google",
  ])(
    "falls back to the generic text for a provider placeholder message when provider is %j",
    (provider) => {
      for (const code of [
        "account_not_linked",
        "email_not_found",
        "SOCIAL_SIGN_IN_NOT_ALLOWED",
        "IMPERSONATION_BLOCKED",
      ]) {
        expect(message(code, provider)).toEqual({
          key: "auth.error-social-generic",
        });
      }
    },
  );

  it.each([undefined, null, 42, ["google"], { id: "google" }])(
    "falls back to the generic text for a non-string provider %j",
    (provider) => {
      expect(message("account_not_linked", provider)).toEqual({
        key: "auth.error-social-generic",
      });
    },
  );

  it("does not need a provider for messages without a placeholder", () => {
    expect(message("SIGNUP_DISABLED", undefined)).toEqual({
      key: "core.auth-errors.signup-disabled",
    });
    expect(message("signup_disabled", "evil")).toEqual({
      key: "auth.error-social-sign-up-first",
    });
    expect(message("email_not_verified", undefined)).toEqual({
      key: "auth.error-email-not-verified",
    });
  });

  it("falls back to the generic text with no providers configured", () => {
    expect(
      socialErrorMessage({
        error: "account_not_linked",
        provider: "google",
        providers: [],
      }),
    ).toEqual({ key: "auth.error-social-generic" });
  });

  it("never puts query text into the result", () => {
    const result = message("<script>alert(1)</script>", "<img src=x>");

    expect(JSON.stringify(result)).toBe('{"key":"auth.error-social-generic"}');
  });

  test.prop([
    fc
      .string()
      .filter(
        (value) =>
          ![
            "account_not_linked",
            "signup_disabled",
            "SIGNUP_DISABLED",
            "SIGNUP_HANDLER_FAILED",
            "email_not_found",
            "SOCIAL_SIGN_IN_NOT_ALLOWED",
            "IMPERSONATION_BLOCKED",
            "email_not_verified",
            "EMAIL_NOT_VERIFIED",
            "SECOND_FACTOR_REQUIRED",
            "access_denied",
          ].includes(value),
      ),
    fc.string(),
  ])("maps any other error to the generic key", (error, provider) => {
    expect(message(error, provider)).toEqual({
      key: "auth.error-social-generic",
    });
  });
});
