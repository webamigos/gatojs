import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { twoFactorErrorKey } from "../two-factor-error";

describe("twoFactorErrorKey", () => {
  it.each([
    [401, "INVALID_CODE", "auth.error-two-factor-code"],
    [401, "INVALID_BACKUP_CODE", "auth.error-two-factor-backup-code"],
    [
      400,
      "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE",
      "auth.error-two-factor-expired",
    ],
    [401, "INVALID_TWO_FACTOR_COOKIE", "auth.error-two-factor-expired"],
    [400, "TOTP_NOT_ENABLED", "auth.error-two-factor-expired"],
    [400, "BACKUP_CODES_NOT_ENABLED", "auth.error-two-factor-expired"],
    [429, "ACCOUNT_TEMPORARILY_LOCKED", "auth.error-two-factor-locked"],
    [429, "TWO_FACTOR_TRY_AGAIN", "auth.error-two-factor-try-again"],
    [403, "BANNED_USER", "auth.error-suspended"],
    [403, "TWO_FACTOR_NOT_PENDING", "auth.error-two-factor-generic"],
    [400, "SOMETHING_NEW", "auth.error-two-factor-generic"],
    [500, "SOMETHING_NEW", "auth.error-two-factor-generic"],
  ])("%i %s gives %s", (status, code, key) => {
    expect(twoFactorErrorKey({ status, code })).toBe(key);
  });

  it("reads 429 without a code as the short request limit, not as the lock", () => {
    expect(twoFactorErrorKey({ status: 429 })).toBe(
      "auth.error-two-factor-rate-limited",
    );
  });

  it.each(["SOMETHING_NEW", "INVALID_CODE", "RATE_LIMITED", "toString"])(
    "reads 429 with the code %s as the short request limit",
    (code) => {
      expect(twoFactorErrorKey({ status: 429, code })).toBe(
        "auth.error-two-factor-rate-limited",
      );
    },
  );

  it.each([{ status: 500 }, { status: 401 }, { status: 400 }, {}])(
    "gives the generic text for %j without a code",
    (error) => {
      expect(twoFactorErrorKey(error)).toBe("auth.error-two-factor-generic");
    },
  );

  it.each(["__proto__", "constructor", "toString", "hasOwnProperty"])(
    "gives the generic text for the object key %s",
    (code) => {
      expect(twoFactorErrorKey({ status: 400, code })).toBe(
        "auth.error-two-factor-generic",
      );
    },
  );

  test.prop([
    fc.string({ minLength: 1 }).map((text) => `unknown ${text}`),
    fc.constantFrom(400, 401, 403, 500),
  ])("never answers with the text of an unknown code", (code, status) => {
    expect(twoFactorErrorKey({ status, code })).toBe(
      "auth.error-two-factor-generic",
    );
  });
});
