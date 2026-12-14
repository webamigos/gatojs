import { describe, expect, it } from "vitest";
import { isSensitiveKey } from "../sensitive-keys";
import { secretValuesFromEnv } from "../redact";

describe("isSensitiveKey: review additions", () => {
  it.each([
    "pass",
    "SMTP_PASS",
    "dbPass",
    "pwd",
    "db_pwd",
    "credentials",
    "awsCredential",
    "masterKey",
    "ENCRYPTION_MASTER_KEY",
    "signing-key",
    "signing_key",
    "hmacKey",
  ])("%s is sensitive", (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  it.each(["monkey", "keyboard", "key", "KEY", "turkey", "name", "keys"])(
    "%s is not sensitive",
    (key) => {
      expect(isSensitiveKey(key)).toBe(false);
    },
  );
});

describe("secretValuesFromEnv: review additions", () => {
  it("keeps SMTP_PASS and ENCRYPTION_MASTER_KEY with 8 or more characters", () => {
    expect(
      secretValuesFromEnv({
        SMTP_PASS: "smtp-pass-value-1",
        ENCRYPTION_MASTER_KEY: "master-key-value-1",
        DB_PWD: "12345678",
        SMTP_HOST: "localhost-mail-host",
        MONKEY: "banana-banana",
        KEYBOARD_LAYOUT: "qwerty-layout",
        SMTP_PASS_SHORT: undefined,
      }),
    ).toEqual(
      new Map([
        ["smtp-pass-value-1", "SMTP_PASS"],
        ["master-key-value-1", "ENCRYPTION_MASTER_KEY"],
        ["12345678", "DB_PWD"],
      ]),
    );
  });

  it("skips SMTP_PASS shorter than 8 characters", () => {
    expect(secretValuesFromEnv({ SMTP_PASS: "1234567" })).toEqual(new Map());
  });
});
