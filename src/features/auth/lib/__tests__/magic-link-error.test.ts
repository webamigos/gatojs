import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { magicLinkErrorMessage } from "../magic-link-error";

const RECORDED_CODES = [
  "INVALID_TOKEN",
  "SIGNUP_DISABLED",
  "INVITATION_INVALID",
  "SIGNUP_HANDLER_FAILED",
  "IMPERSONATION_BLOCKED",
  "RATE_LIMITED",
  "SECOND_FACTOR_REQUIRED",
];

describe("magicLinkErrorMessage", () => {
  it.each([
    ["INVALID_TOKEN", "auth.error-magic-link-invalid"],
    ["SIGNUP_DISABLED", "core.auth-errors.signup-disabled"],
    ["INVITATION_INVALID", "core.auth-errors.invitation-invalid"],
    ["SIGNUP_HANDLER_FAILED", "core.auth-errors.signup-handler-failed"],
    ["IMPERSONATION_BLOCKED", "auth.error-magic-link-impersonating"],
    ["RATE_LIMITED", "auth.error-magic-link-rate-limited"],
    ["SECOND_FACTOR_REQUIRED", "auth.error-second-factor"],
  ])("maps %s to %s", (error, key) => {
    expect(magicLinkErrorMessage(error)).toEqual({ key });
  });

  it.each([
    "BANNED_USER",
    "INVALID_NAME",
    "anything",
    "new_user_signup_disabled",
    "failed_to_create_user",
    "user_not_found",
    "failed_to_create_session",
    "invalid_token",
    "rate_limited",
    "",
  ])("maps %j to the generic magic-link text", (error) => {
    expect(magicLinkErrorMessage(error)).toEqual({
      key: "auth.error-magic-link-generic",
    });
  });

  it.each(["__proto__", "constructor", "toString", "hasOwnProperty"])(
    "maps the object key %s to the generic text",
    (error) => {
      expect(magicLinkErrorMessage(error)).toEqual({
        key: "auth.error-magic-link-generic",
      });
    },
  );

  it("never uses the social keys for a magic-link code", () => {
    expect(magicLinkErrorMessage("IMPERSONATION_BLOCKED")).not.toEqual({
      key: "auth.error-social-impersonating",
    });
    expect(magicLinkErrorMessage("anything")).not.toEqual({
      key: "auth.error-social-generic",
    });
  });

  it("reads the first value of a repeated error", () => {
    expect(magicLinkErrorMessage(["INVALID_TOKEN"])).toEqual({
      key: "auth.error-magic-link-invalid",
    });
    expect(magicLinkErrorMessage(["IMPERSONATION_BLOCKED", "x"])).toEqual({
      key: "auth.error-magic-link-impersonating",
    });
  });

  it("returns null without an error", () => {
    expect(magicLinkErrorMessage(undefined)).toBeNull();
  });

  it("returns null for a null error", () => {
    expect(magicLinkErrorMessage(null)).toBeNull();
  });

  test.prop([fc.string().filter((value) => !RECORDED_CODES.includes(value))])(
    "maps every unrecorded string to the generic text",
    (error) => {
      expect(magicLinkErrorMessage(error)).toEqual({
        key: "auth.error-magic-link-generic",
      });
    },
  );

  test.prop([fc.string()])(
    "answers only with a key, never with the query text",
    (error) => {
      const message = magicLinkErrorMessage(error);

      expect(Object.keys(message ?? {})).toEqual(["key"]);
      expect([
        "auth.error-magic-link-invalid",
        "core.auth-errors.signup-disabled",
        "core.auth-errors.invitation-invalid",
        "core.auth-errors.signup-handler-failed",
        "auth.error-magic-link-impersonating",
        "auth.error-magic-link-rate-limited",
        "auth.error-second-factor",
        "auth.error-magic-link-generic",
      ]).toContain(message?.key);
    },
  );
});
