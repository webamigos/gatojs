import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { socialErrorMessage } from "../social-error";

const providers = [{ id: "google", label: "Google" }];

function message(
  error: unknown,
  provider: unknown = "google",
  passwordEnabled: boolean | undefined = false,
) {
  return socialErrorMessage({ error, provider, providers, passwordEnabled });
}

describe("socialErrorMessage with passwords off", () => {
  it.each([
    ["account_not_linked", "auth.error-account-not-linked-passwords-off"],
    [
      "SOCIAL_SIGN_IN_NOT_ALLOWED",
      "auth.error-social-not-allowed-passwords-off",
    ],
  ])("maps %s to %s with the provider label", (error, key) => {
    expect(message(error)).toStrictEqual({
      key,
      values: { provider: "Google" },
    });
  });

  it("maps signup_disabled to the ask-an-administrator text", () => {
    expect(message("signup_disabled")).toStrictEqual({
      key: "auth.error-social-sign-up-first-passwords-off",
    });
  });

  it.each([["weird"], [""], [5], [["account_not_linked"]]])(
    "maps the unmapped error %j to the generic text without a password",
    (error) => {
      expect(message(error)).toStrictEqual({
        key: "auth.error-social-generic-passwords-off",
      });
    },
  );

  it.each(["account_not_linked", "SOCIAL_SIGN_IN_NOT_ALLOWED"])(
    "maps %s of a provider that is not configured to the generic text without a password",
    (error) => {
      expect(message(error, "evil")).toStrictEqual({
        key: "auth.error-social-generic-passwords-off",
      });
    },
  );

  it.each([
    ["SIGNUP_DISABLED", { key: "core.auth-errors.signup-disabled" }],
    [
      "SIGNUP_HANDLER_FAILED",
      { key: "core.auth-errors.signup-handler-failed" },
    ],
    ["email_not_verified", { key: "auth.error-email-not-verified" }],
    ["EMAIL_NOT_VERIFIED", { key: "auth.error-email-not-verified" }],
    [
      "email_not_found",
      {
        key: "auth.error-provider-no-email",
        values: { provider: "Google" },
      },
    ],
    [
      "IMPERSONATION_BLOCKED",
      {
        key: "auth.error-social-impersonating",
        values: { provider: "Google" },
      },
    ],
  ])("keeps the text of %s, which names no password", (error, expected) => {
    expect(message(error)).toStrictEqual(expected);
  });

  it.each([["access_denied"], [undefined], [null]])(
    "shows nothing for %j",
    (error) => {
      expect(message(error)).toBeNull();
    },
  );

  test.prop([fc.string(), fc.string()])(
    "never answers with a text that names the password",
    (error, provider) => {
      expect([
        "auth.error-account-not-linked",
        "auth.error-social-not-allowed",
        "auth.error-social-generic",
        "auth.error-social-sign-up-first",
      ]).not.toContain(message(error, provider)?.key);
    },
  );
});

describe("socialErrorMessage with passwords explicitly on", () => {
  it.each([
    [
      "account_not_linked",
      {
        key: "auth.error-account-not-linked",
        values: { provider: "Google" },
      },
    ],
    [
      "SOCIAL_SIGN_IN_NOT_ALLOWED",
      {
        key: "auth.error-social-not-allowed",
        values: { provider: "Google" },
      },
    ],
    ["signup_disabled", { key: "auth.error-social-sign-up-first" }],
    ["weird", { key: "auth.error-social-generic" }],
  ])("keeps the text of %s", (error, expected) => {
    expect(message(error, "google", true)).toStrictEqual(expected);
  });
});
