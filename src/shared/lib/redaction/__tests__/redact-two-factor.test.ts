import { describe, expect, it } from "vitest";
import { redact } from "../redact";
import { isRedactedKey } from "../sensitive-keys";

describe("redaction of two-factor values", () => {
  it("hides the address for the app and the backup codes, and keeps an error code", () => {
    expect(
      redact({ totpURI: "x", backupCodes: ["y"], code: "INVALID_CODE" }),
    ).toEqual({
      totpURI: "[REDACTED]",
      backupCodes: "[REDACTED]",
      code: "INVALID_CODE",
    });
  });

  it("hides them inside a nested response body", () => {
    expect(
      redact({
        body: { method: "totp", totpURI: "x", backupCodes: ["y", "z"] },
      }),
    ).toEqual({
      body: {
        method: "totp",
        totpURI: "[REDACTED]",
        backupCodes: "[REDACTED]",
      },
    });
  });

  it.each(["totpURI", "totp_uri", "TOTP-URI", "backupCodes", "backup_codes"])(
    "%s is redacted",
    (key) => {
      expect(isRedactedKey(key)).toBe(true);
    },
  );

  it.each([
    "code",
    "codes",
    "errorCode",
    "statusCode",
    "remaining",
    "backupCodesLeft",
    "newBackupCodes",
    "totpUriShown",
    "twoFactorEnabled",
  ])("%s stays readable", (key) => {
    expect(isRedactedKey(key)).toBe(false);
  });
});
