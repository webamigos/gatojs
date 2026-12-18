// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { checkEnv, type MailTransportDescriptor } from "@gatojs/env";
import { afterEach, describe, expect, it, vi } from "vitest";
import { envSchema, readMailSesEnv } from "../env";

const SES: MailTransportDescriptor = {
  id: "ses",
  module: "mail-ses",
  enabled: true,
};

const BASE = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/gato_test",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Acme <noreply@example.com>",
};

const REGION_REQUIRED =
  'SES_REGION or AWS_REGION is required when MAIL_PROVIDER is "ses"';
const MISSING_SECRET =
  "AWS credentials is half-configured: AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY must all be set or all be omitted (missing: AWS_SECRET_ACCESS_KEY)";
const MISSING_KEY_ID =
  "AWS credentials is half-configured: AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY must all be set or all be omitted (missing: AWS_ACCESS_KEY_ID)";
const SIZE_CAP =
  'MAIL_MAX_MESSAGE_BYTES must be at most 28000000 when MAIL_PROVIDER is "ses": Amazon SES counts the encoded message';

function check(source: Record<string, string | undefined>) {
  return checkEnv({ ...BASE, ...source }, [envSchema], {
    mailTransports: [SES],
  });
}

function issuesOf(source: Record<string, string | undefined>) {
  const result = check(source);
  return result.ok ? [] : result.issues;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("mail-ses env: region", () => {
  it("requires SES_REGION or AWS_REGION when MAIL_PROVIDER is ses", () => {
    expect(issuesOf({ MAIL_PROVIDER: "ses" })).toEqual([
      { name: "SES_REGION", message: REGION_REQUIRED },
    ]);
  });

  it("requires a region for MAIL_PROVIDER written with spaces and capitals", () => {
    expect(issuesOf({ MAIL_PROVIDER: " SES " })).toEqual([
      { name: "SES_REGION", message: REGION_REQUIRED },
    ]);
  });

  it("treats blank region variables as unset", () => {
    expect(
      issuesOf({ MAIL_PROVIDER: "ses", SES_REGION: "", AWS_REGION: "  " }),
    ).toEqual([{ name: "SES_REGION", message: REGION_REQUIRED }]);
  });

  it("accepts AWS_REGION alone", () => {
    expect(check({ MAIL_PROVIDER: "ses", AWS_REGION: "us-east-1" }).ok).toBe(
      true,
    );
  });

  it("accepts SES_REGION alone", () => {
    expect(check({ MAIL_PROVIDER: "ses", SES_REGION: "eu-west-1" }).ok).toBe(
      true,
    );
  });

  it("does not require a region when another provider is selected", () => {
    expect(
      check({ MAIL_PROVIDER: "smtp", SMTP_URL: "smtp://localhost:1025" }).ok,
    ).toBe(true);
    expect(check({}).ok).toBe(true);
  });
});

describe("mail-ses env: AWS credentials", () => {
  it("refuses an access key id without the secret key when MAIL_PROVIDER is ses", () => {
    expect(
      issuesOf({
        MAIL_PROVIDER: "ses",
        SES_REGION: "eu-west-1",
        AWS_ACCESS_KEY_ID: "AKIAEXAMPLE",
      }),
    ).toEqual([{ name: "AWS_ACCESS_KEY_ID", message: MISSING_SECRET }]);
  });

  it("refuses a secret key without the access key id when MAIL_PROVIDER is ses", () => {
    expect(
      issuesOf({
        MAIL_PROVIDER: "ses",
        SES_REGION: "eu-west-1",
        AWS_SECRET_ACCESS_KEY: "wJalr-secret",
      }),
    ).toEqual([{ name: "AWS_ACCESS_KEY_ID", message: MISSING_KEY_ID }]);
  });

  it("accepts no keys at all, leaving credentials to the default AWS chain", () => {
    expect(check({ MAIL_PROVIDER: "ses", SES_REGION: "eu-west-1" }).ok).toBe(
      true,
    );
  });

  it("accepts both keys", () => {
    expect(
      check({
        MAIL_PROVIDER: "ses",
        SES_REGION: "eu-west-1",
        AWS_ACCESS_KEY_ID: "AKIAEXAMPLE",
        AWS_SECRET_ACCESS_KEY: "wJalr-secret",
      }).ok,
    ).toBe(true);
  });

  it("raises no credentials issue when SMTP is selected", () => {
    expect(
      check({
        MAIL_PROVIDER: "smtp",
        SMTP_URL: "smtp://localhost:1025",
        AWS_ACCESS_KEY_ID: "AKIAEXAMPLE",
      }).ok,
    ).toBe(true);
  });

  it("raises no credentials issue when no provider is set", () => {
    expect(check({ AWS_ACCESS_KEY_ID: "AKIAEXAMPLE" }).ok).toBe(true);
  });
});

describe("mail-ses env: message size cap", () => {
  it("refuses MAIL_MAX_MESSAGE_BYTES above 28000000 when MAIL_PROVIDER is ses", () => {
    expect(
      issuesOf({
        MAIL_PROVIDER: "ses",
        SES_REGION: "eu-west-1",
        MAIL_MAX_MESSAGE_BYTES: "28000001",
      }),
    ).toEqual([{ name: "MAIL_MAX_MESSAGE_BYTES", message: SIZE_CAP }]);
  });

  it("accepts exactly 28000000 and keeps the core number in the parsed env", () => {
    const result = check({
      MAIL_PROVIDER: "ses",
      SES_REGION: "eu-west-1",
      MAIL_MAX_MESSAGE_BYTES: "28000000",
    });

    expect(result.ok).toBe(true);
    expect(result.ok && result.env.MAIL_MAX_MESSAGE_BYTES).toBe(28000000);
    expect(result.ok && result.env.MAIL_PROVIDER).toBe("ses");
  });

  it("accepts an unset MAIL_MAX_MESSAGE_BYTES with ses", () => {
    expect(check({ MAIL_PROVIDER: "ses", SES_REGION: "eu-west-1" }).ok).toBe(
      true,
    );
  });

  it("does not apply the SES cap when SMTP is selected", () => {
    expect(
      check({
        MAIL_PROVIDER: "smtp",
        SMTP_URL: "smtp://localhost:1025",
        MAIL_MAX_MESSAGE_BYTES: "41943040",
      }).ok,
    ).toBe(true);
  });

  it("does not apply the SES cap when no provider is set", () => {
    expect(check({ MAIL_MAX_MESSAGE_BYTES: "41943040" }).ok).toBe(true);
  });
});

describe("readMailSesEnv", () => {
  it("takes the region from AWS_REGION when SES_REGION is unset", () => {
    expect(readMailSesEnv({ AWS_REGION: "us-east-1" })).toEqual({
      region: "us-east-1",
      configurationSet: undefined,
    });
  });

  it("prefers SES_REGION over AWS_REGION", () => {
    expect(
      readMailSesEnv({ SES_REGION: "eu-west-1", AWS_REGION: "us-east-1" })
        .region,
    ).toBe("eu-west-1");
  });

  it("falls back to AWS_REGION when SES_REGION is blank", () => {
    expect(
      readMailSesEnv({ SES_REGION: "", AWS_REGION: "us-east-1" }).region,
    ).toBe("us-east-1");
  });

  it("returns the configuration set", () => {
    expect(
      readMailSesEnv({ SES_REGION: "eu-west-1", SES_CONFIGURATION_SET: "app" }),
    ).toEqual({ region: "eu-west-1", configurationSet: "app" });
  });

  it("treats a blank configuration set as none", () => {
    expect(
      readMailSesEnv({ SES_REGION: "eu-west-1", SES_CONFIGURATION_SET: "" })
        .configurationSet,
    ).toBeUndefined();
  });

  it("throws the region message when neither SES_REGION nor AWS_REGION is set", () => {
    expect(() => readMailSesEnv({ SES_CONFIGURATION_SET: "app" })).toThrow(
      new Error(REGION_REQUIRED),
    );
  });

  it("throws the region message when both region variables are blank", () => {
    expect(() => readMailSesEnv({ SES_REGION: "", AWS_REGION: "  " })).toThrow(
      new Error(REGION_REQUIRED),
    );
  });

  it("trims the region and the configuration set", () => {
    expect(
      readMailSesEnv({
        SES_REGION: " eu-west-1 ",
        SES_CONFIGURATION_SET: " app ",
      }),
    ).toEqual({ region: "eu-west-1", configurationSet: "app" });
  });

  it("reads process.env when no source is given", () => {
    vi.stubEnv("SES_REGION", "ap-south-1");
    vi.stubEnv("AWS_REGION", "us-east-1");
    vi.stubEnv("SES_CONFIGURATION_SET", "transactional");

    expect(readMailSesEnv()).toEqual({
      region: "ap-south-1",
      configurationSet: "transactional",
    });
  });

  test.prop([
    fc.stringMatching(/^[a-z]{2}-[a-z]{4,9}-[1-9]$/),
    fc.stringMatching(/^[a-z]{2}-[a-z]{4,9}-[1-9]$/),
  ])("returns SES_REGION whatever AWS_REGION says", (sesRegion, awsRegion) => {
    expect(
      readMailSesEnv({ SES_REGION: sesRegion, AWS_REGION: awsRegion }).region,
    ).toBe(sesRegion);
  });
});
