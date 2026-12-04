import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  checkEnv,
  envWarnings,
  formatEnvReport,
  mailRules,
  type EnvIssue,
  type EnvSource,
  type TargetEnv,
} from "../index";

const validCoreWithoutMail = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/wa",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
};

const NO_PROVIDER_IN_PRODUCTION =
  "no mail provider configured for production: set SMTP_HOST, SMTP_URL or RESEND_API_KEY, or MAIL_PROVIDER=console to send no mail";

const STAGING_WITHOUT_PROVIDER =
  "no mail provider configured for staging: mail is only logged";

const UNKNOWN_TARGET_ENV_MESSAGE =
  "must be one of local, test, e2e, ci, staging, production";

function issuesOf(source: EnvSource): EnvIssue[] {
  const result = checkEnv({ ...validCoreWithoutMail, ...source }, []);
  return result.ok ? [] : result.issues;
}

describe("checkEnv: the production mail rule follows TARGET_ENV", () => {
  it("TARGET_ENV=production without NODE_ENV and without a provider → the ADR-64 issue on MAIL_PROVIDER", () => {
    expect(issuesOf({ TARGET_ENV: "production" })).toEqual([
      { name: "MAIL_PROVIDER", message: NO_PROVIDER_IN_PRODUCTION },
    ]);
  });

  it("TARGET_ENV=production with NODE_ENV=development and no provider → the same issue", () => {
    expect(
      issuesOf({ TARGET_ENV: "production", NODE_ENV: "development" }),
    ).toEqual([{ name: "MAIL_PROVIDER", message: NO_PROVIDER_IN_PRODUCTION }]);
  });

  it("TARGET_ENV=' Production ' is resolved before the rule → the same issue", () => {
    expect(issuesOf({ TARGET_ENV: " Production " })).toEqual([
      { name: "MAIL_PROVIDER", message: NO_PROVIDER_IN_PRODUCTION },
    ]);
  });

  it("TARGET_ENV=production with blank mail variables → the same issue", () => {
    expect(
      issuesOf({
        TARGET_ENV: "production",
        MAIL_PROVIDER: " ",
        SMTP_URL: "",
        SMTP_HOST: "",
        RESEND_API_KEY: "   ",
      }),
    ).toEqual([{ name: "MAIL_PROVIDER", message: NO_PROVIDER_IN_PRODUCTION }]);
  });

  it("unset TARGET_ENV with NODE_ENV=production derives production → the same issue", () => {
    expect(issuesOf({ NODE_ENV: "production" })).toEqual([
      { name: "MAIL_PROVIDER", message: NO_PROVIDER_IN_PRODUCTION },
    ]);
  });

  it("TARGET_ENV=production keeps the exact ADR-64 startup report line", () => {
    const result = checkEnv(
      { ...validCoreWithoutMail, TARGET_ENV: "production" },
      [],
    );

    expect(result.ok ? "" : formatEnvReport(result.issues)).toBe(
      "Invalid environment variables (1):\n- MAIL_PROVIDER: no mail provider configured for production: set SMTP_HOST, SMTP_URL or RESEND_API_KEY, or MAIL_PROVIDER=console to send no mail",
    );
  });

  it.each([
    ["MAIL_PROVIDER=console", { MAIL_PROVIDER: "console" }],
    ["only SMTP_HOST", { SMTP_HOST: "relay.internal" }],
    ["only SMTP_URL", { SMTP_URL: "smtp://127.0.0.1:1025" }],
    ["only RESEND_API_KEY", { RESEND_API_KEY: "re_live" }],
  ])("TARGET_ENV=production with %s → valid", (_, mail) => {
    expect(issuesOf({ TARGET_ENV: "production", ...mail })).toEqual([]);
  });

  it.each(["staging", "e2e", "ci", "local", "test"])(
    "TARGET_ENV=%s without a provider → valid",
    (targetEnv) => {
      expect(issuesOf({ TARGET_ENV: targetEnv })).toEqual([]);
    },
  );

  it.each(["staging", "e2e", "ci", "local", "test"])(
    "TARGET_ENV=%s with NODE_ENV=production and no provider → valid",
    (targetEnv) => {
      expect(
        issuesOf({ TARGET_ENV: targetEnv, NODE_ENV: "production" }),
      ).toEqual([]);
    },
  );

  it("an unknown TARGET_ENV without a provider is reported on TARGET_ENV instead of crashing the check", () => {
    const result = checkEnv(
      { ...validCoreWithoutMail, TARGET_ENV: "prod", NODE_ENV: "production" },
      [],
    );

    expect(result).toEqual({
      ok: false,
      issues: expect.arrayContaining([
        { name: "TARGET_ENV", message: UNKNOWN_TARGET_ENV_MESSAGE },
      ]),
    });
  });
});

describe("mailRules on its own", () => {
  const mailOnly = z
    .object({
      TARGET_ENV: z.string().optional(),
      NODE_ENV: z.string().optional(),
      MAIL_PROVIDER: z.string().optional(),
    })
    .superRefine(mailRules);

  it("TARGET_ENV=production without a provider → the ADR-64 issue", () => {
    expect(
      mailOnly
        .safeParse({ TARGET_ENV: "production" })
        .error?.issues.map(({ path, message }) => ({ path, message })),
    ).toEqual([
      { path: ["MAIL_PROVIDER"], message: NO_PROVIDER_IN_PRODUCTION },
    ]);
  });

  it("TARGET_ENV=e2e with NODE_ENV=production and no provider → valid", () => {
    expect(
      mailOnly.safeParse({ TARGET_ENV: "e2e", NODE_ENV: "production" }).success,
    ).toBe(true);
  });
});

describe("envWarnings", () => {
  it("staging without any mail variable → exactly the staging mail line", () => {
    expect(envWarnings({ TARGET_ENV: "staging" })).toEqual([
      "no mail provider configured for staging: mail is only logged",
    ]);
  });

  it("staging with blank mail variables → the staging mail line", () => {
    expect(
      envWarnings({
        TARGET_ENV: "staging",
        MAIL_PROVIDER: "",
        SMTP_HOST: "  ",
        SMTP_URL: undefined,
        RESEND_API_KEY: " ",
      }),
    ).toEqual([STAGING_WITHOUT_PROVIDER]);
  });

  it.each([
    ["MAIL_PROVIDER=console", { MAIL_PROVIDER: "console" }],
    ["SMTP_HOST", { SMTP_HOST: "relay.internal" }],
    ["SMTP_URL", { SMTP_URL: "smtp://127.0.0.1:1025" }],
    ["RESEND_API_KEY", { RESEND_API_KEY: "re_live" }],
  ])("staging with %s → no warning", (_, mail) => {
    expect(envWarnings({ TARGET_ENV: "staging", ...mail })).toEqual([]);
  });

  it.each(["local", "test", "e2e", "ci", "production"] as const)(
    "%s without any mail variable → no warning",
    (targetEnv) => {
      expect(envWarnings({ TARGET_ENV: targetEnv })).toEqual([]);
    },
  );

  it("works on the env returned by checkEnv for staging without a provider", () => {
    const result = checkEnv(
      { ...validCoreWithoutMail, TARGET_ENV: "staging" },
      [],
    );
    if (!result.ok) {
      throw new Error(formatEnvReport(result.issues));
    }

    expect(envWarnings(result.env)).toEqual([STAGING_WITHOUT_PROVIDER]);
  });

  it("works on the env returned by checkEnv for staging with SMTP_URL", () => {
    const result = checkEnv(
      {
        ...validCoreWithoutMail,
        TARGET_ENV: "staging",
        SMTP_URL: "smtp://127.0.0.1:1025",
      },
      [],
    );
    if (!result.ok) {
      throw new Error(formatEnvReport(result.issues));
    }

    expect(envWarnings(result.env)).toEqual([]);
  });

  const notStaging = fc.constantFrom<TargetEnv>(
    "local",
    "test",
    "e2e",
    "ci",
    "production",
  );

  const mailVariables = fc.record(
    {
      MAIL_PROVIDER: fc.constantFrom("", " ", "console", "smtp", "resend"),
      SMTP_HOST: fc.constantFrom("", "  ", "relay.internal"),
      SMTP_URL: fc.constantFrom("", "smtp://127.0.0.1:1025"),
      RESEND_API_KEY: fc.constantFrom("", "\t", "re_live"),
    },
    { requiredKeys: [] },
  );

  test.prop([notStaging, mailVariables])(
    "any environment other than staging never warns, whatever the mail variables",
    (targetEnv, mail) => {
      expect(envWarnings({ TARGET_ENV: targetEnv, ...mail })).toEqual([]);
    },
  );

  test.prop([
    fc.constantFrom("MAIL_PROVIDER", "SMTP_HOST", "SMTP_URL", "RESEND_API_KEY"),
    fc.stringMatching(/^[a-z][a-z0-9:/._-]{0,20}$/),
    mailVariables,
  ])(
    "staging with any one mail variable set to a non-blank value never warns",
    (name, value, mail) => {
      expect(
        envWarnings({ TARGET_ENV: "staging", ...mail, [name]: value }),
      ).toEqual([]);
    },
  );
});
