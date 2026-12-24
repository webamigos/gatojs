import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  authEnvSchema,
  checkBuildEnv,
  checkEnv,
  externalServiceEnvSchema,
  formatMissingEnvReport,
  type EnvSource,
  type MailTransportDescriptor,
} from "../index";

const validCore: EnvSource = {
  DATABASE_URL: "postgresql://localhost:5432/app",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "https://app.example.com",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  SMTP_URL: "smtp://mail.internal:587",
};

const EXAMPLE_SECRET = "change-me-to-a-random-string-of-at-least-32-chars";
const EXAMPLE_SECRET_ISSUE = {
  name: "BETTER_AUTH_SECRET",
  message: "must not be the .env.example value in staging or production",
};
const DATABASE_URL_UNSET = {
  name: "DATABASE_URL",
  message: "Invalid input: expected string, received undefined",
};
const NO_PROVIDER_IN_PRODUCTION = {
  name: "MAIL_PROVIDER",
  message:
    "no mail provider configured for production: set SMTP_HOST, SMTP_URL or RESEND_API_KEY, or MAIL_PROVIDER=console to send no mail",
};
const BILLING_SECRET = "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=";

function transport(
  id: string,
  module: string,
  detectFrom?: string,
): MailTransportDescriptor {
  return {
    id,
    module,
    enabled: true,
    ...(detectFrom === undefined ? {} : { detectFrom }),
  };
}

function schemaReporting(params?: { missing: string[] }) {
  return z
    .unknown()
    .superRefine((_, ctx) => {
      ctx.addIssue({
        code: "custom",
        path: ["DEMO_TOKEN"],
        message: "demo problem",
        ...(params === undefined ? {} : { params }),
      });
    })
    .overwrite(() => ({}));
}

const DEMO_PROBLEM = { name: "DEMO_TOKEN", message: "demo problem" };

describe("checkBuildEnv: core variables", () => {
  it("a complete valid environment has no findings", () => {
    expect(checkBuildEnv(validCore, [])).toStrictEqual({
      invalid: [],
      missing: [],
    });
  });

  it("an unset required variable is missing, not invalid", () => {
    expect(
      checkBuildEnv({ ...validCore, DATABASE_URL: undefined }, []),
    ).toStrictEqual({ invalid: [], missing: [DATABASE_URL_UNSET] });
  });

  it.each([
    ["DATABASE_URL", ""],
    ["BETTER_AUTH_SECRET", "   "],
  ])("a blank %s (%j) is missing, not invalid", (name, value) => {
    const findings = checkBuildEnv({ ...validCore, [name]: value }, []);

    expect(findings.invalid).toEqual([]);
    expect(findings.missing.map((issue) => issue.name)).toEqual([name]);
  });

  it("splits an invalid value from an unset variable", () => {
    expect(
      checkBuildEnv(
        { ...validCore, APP_URL: "not a url", DATABASE_URL: undefined },
        [],
      ),
    ).toStrictEqual({
      invalid: [{ name: "APP_URL", message: "Invalid URL" }],
      missing: [DATABASE_URL_UNSET],
    });
  });
});

describe("the .env.example secret next to an unset required variable", () => {
  const source = {
    ...validCore,
    BETTER_AUTH_SECRET: EXAMPLE_SECRET,
    DATABASE_URL: undefined,
  };

  it("checkBuildEnv reports it as invalid in production", () => {
    expect(
      checkBuildEnv({ ...source, TARGET_ENV: "production" }, []),
    ).toStrictEqual({
      invalid: [EXAMPLE_SECRET_ISSUE],
      missing: [DATABASE_URL_UNSET],
    });
  });

  it("checkEnv reports both problems in production", () => {
    const result = checkEnv({ ...source, TARGET_ENV: "production" }, []);

    expect(result).toEqual({
      ok: false,
      issues: expect.arrayContaining([
        DATABASE_URL_UNSET,
        EXAMPLE_SECRET_ISSUE,
      ]),
    });
    expect(result).toHaveProperty("issues.length", 2);
  });

  it("is not reported for the local target", () => {
    expect(checkBuildEnv({ ...source, TARGET_ENV: "local" }, [])).toStrictEqual(
      { invalid: [], missing: [DATABASE_URL_UNSET] },
    );
    expect(checkEnv({ ...source, TARGET_ENV: "local" }, [])).toStrictEqual({
      ok: false,
      issues: [DATABASE_URL_UNSET],
    });
  });
});

describe("checkBuildEnv: rules about more than one variable", () => {
  it("SMTP_USER without SMTP_PASS is missing", () => {
    expect(
      checkBuildEnv(
        {
          ...validCore,
          SMTP_URL: undefined,
          SMTP_HOST: "mail.internal",
          SMTP_USER: "mailer",
        },
        [],
      ),
    ).toStrictEqual({
      invalid: [],
      missing: [
        {
          name: "SMTP_USER",
          message:
            "SMTP authentication is half-configured: SMTP_USER, SMTP_PASS must all be set or all be omitted (missing: SMTP_PASS)",
        },
      ],
    });
  });

  it("a social provider with only its client id is missing", () => {
    expect(
      checkBuildEnv(
        { ...validCore, AUTH_GOOGLE_CLIENT_ID: "google-client" },
        [],
        { socialProviderIds: ["google"] },
      ),
    ).toStrictEqual({
      invalid: [],
      missing: [
        {
          name: "AUTH_GOOGLE_CLIENT_ID",
          message:
            "social provider google is half-configured: AUTH_GOOGLE_CLIENT_ID, AUTH_GOOGLE_CLIENT_SECRET must all be set or all be omitted (missing: AUTH_GOOGLE_CLIENT_SECRET)",
        },
      ],
    });
  });

  it("a previous service secret without the current one is missing", () => {
    expect(
      checkBuildEnv(
        { ...validCore, BILLING_SERVICE_PREVIOUS_SECRET: BILLING_SECRET },
        [externalServiceEnvSchema("BILLING")],
      ),
    ).toStrictEqual({
      invalid: [],
      missing: [
        {
          name: "BILLING_SERVICE_PREVIOUS_SECRET",
          message: "needs BILLING_SERVICE_SECRET",
        },
      ],
    });
  });

  it("no mail provider in production is missing", () => {
    expect(
      checkBuildEnv(
        { ...validCore, SMTP_URL: undefined, TARGET_ENV: "production" },
        [],
      ),
    ).toStrictEqual({ invalid: [], missing: [NO_PROVIDER_IN_PRODUCTION] });
  });

  it("two enabled transports with one id are invalid although MAIL_PROVIDER is unset", () => {
    expect(
      checkBuildEnv(validCore, [], {
        mailTransports: [
          transport("ses", "mail-ses"),
          transport("ses", "acme-mail"),
        ],
      }),
    ).toStrictEqual({
      invalid: [
        {
          name: "MAIL_PROVIDER",
          message:
            'mail transport id "ses" is declared by modules "mail-ses" and "acme-mail"',
        },
      ],
      missing: [],
    });
  });

  it("two detected transports without MAIL_PROVIDER are missing", () => {
    expect(
      checkBuildEnv(
        {
          ...validCore,
          SMTP_URL: undefined,
          RESEND_API_KEY: "re_1",
          POSTMARK_TOKEN: "pm_1",
        },
        [],
        {
          mailTransports: [
            transport("resend", "mail-resend", "RESEND_API_KEY"),
            transport("postmark", "acme-postmark", "POSTMARK_TOKEN"),
          ],
        },
      ),
    ).toStrictEqual({
      invalid: [],
      missing: [
        {
          name: "MAIL_PROVIDER",
          message:
            "set MAIL_PROVIDER: RESEND_API_KEY (resend) and POSTMARK_TOKEN (postmark) both select a mail transport",
        },
      ],
    });
  });

  it("SMTP_URL next to SMTP_HOST is invalid", () => {
    expect(
      checkBuildEnv({ ...validCore, SMTP_HOST: "mail.internal" }, []),
    ).toStrictEqual({
      invalid: [
        {
          name: "SMTP_HOST",
          message:
            "SMTP_URL is set: drop SMTP_HOST, or drop SMTP_URL and use SMTP_HOST",
        },
      ],
      missing: [],
    });
  });
});

describe("checkBuildEnv: module schemas", () => {
  it("a problem marked with a missing variable is missing although the named one is set", () => {
    expect(
      checkBuildEnv({ ...validCore, DEMO_TOKEN: "set" }, [
        schemaReporting({ missing: ["X"] }),
      ]),
    ).toStrictEqual({ invalid: [], missing: [DEMO_PROBLEM] });
  });

  it("a problem marked with an empty list is invalid although the named variable is unset", () => {
    expect(
      checkBuildEnv(validCore, [schemaReporting({ missing: [] })]),
    ).toStrictEqual({ invalid: [DEMO_PROBLEM], missing: [] });
  });

  it.each([
    ["set", { invalid: [DEMO_PROBLEM], missing: [] }],
    [undefined, { invalid: [], missing: [DEMO_PROBLEM] }],
    ["  ", { invalid: [], missing: [DEMO_PROBLEM] }],
  ])(
    "an unmarked problem follows the named variable (%j)",
    (value, findings) => {
      expect(
        checkBuildEnv({ ...validCore, DEMO_TOKEN: value }, [schemaReporting()]),
      ).toStrictEqual(findings);
    },
  );

  it.each([
    [["X"], { invalid: [], missing: [DEMO_PROBLEM] }],
    [[], { invalid: [DEMO_PROBLEM], missing: [] }],
  ])(
    "lists the same problem from two schemas once (missing: %j)",
    (missing, findings) => {
      expect(
        checkBuildEnv(validCore, [
          schemaReporting({ missing }),
          schemaReporting({ missing }),
        ]),
      ).toStrictEqual(findings);
    },
  );
});

describe("checkBuildEnv: RESEND_API_KEY without a usable transport", () => {
  const onlyResendKey = {
    ...validCore,
    SMTP_URL: undefined,
    RESEND_API_KEY: "re_1",
  };

  it("is missing when the module is not installed, because the host can hide SMTP_URL", () => {
    expect(
      checkBuildEnv(onlyResendKey, [], { mailTransports: [] }),
    ).toStrictEqual({
      invalid: [],
      missing: [
        {
          name: "RESEND_API_KEY",
          message:
            'RESEND_API_KEY is read by module "mail-resend", which is not installed; run npm run gato -- add mail-resend',
        },
      ],
    });
  });

  it("is missing when the module is disabled, because the host can hide SMTP_URL", () => {
    expect(
      checkBuildEnv(onlyResendKey, [], {
        mailTransports: [
          {
            ...transport("resend", "mail-resend", "RESEND_API_KEY"),
            enabled: false,
          },
        ],
      }),
    ).toStrictEqual({
      invalid: [],
      missing: [
        {
          name: "RESEND_API_KEY",
          message:
            'RESEND_API_KEY is read by module "mail-resend", which is disabled',
        },
      ],
    });
  });
});

describe("checkBuildEnv: a problem that names no variable", () => {
  it("is invalid and reported as (env)", () => {
    const pathless = z
      .unknown()
      .superRefine((_, ctx) => {
        ctx.addIssue({ code: "custom", path: [], message: "pathless" });
      })
      .overwrite(() => ({}));

    expect(checkBuildEnv(validCore, [pathless])).toStrictEqual({
      invalid: [{ name: "(env)", message: "pathless" }],
      missing: [],
    });
  });
});

describe("formatMissingEnvReport", () => {
  it("formats one problem", () => {
    expect(formatMissingEnvReport([{ name: "A", message: "m" }])).toBe(
      "Environment variables not set during the build (1), checked again at startup:\n- A: m",
    );
  });

  it("formats two problems on two lines", () => {
    expect(
      formatMissingEnvReport([
        { name: "A", message: "m" },
        { name: "B", message: "n" },
      ]),
    ).toBe(
      "Environment variables not set during the build (2), checked again at startup:\n- A: m\n- B: n",
    );
  });
});

describe("authEnvSchema", () => {
  it("parses an empty environment, because it requires no variable", () => {
    expect(authEnvSchema.parse({})).toMatchObject({
      TARGET_ENV: "local",
      AUTH_PUBLIC_SIGNUP: false,
      MULTI_ORG: false,
    });
  });

  it("resolves the production target from NODE_ENV", () => {
    expect(
      authEnvSchema.parse({
        NODE_ENV: "production",
        MAIL_PROVIDER: " Console ",
        AUTH_PUBLIC_SIGNUP: "true",
        MULTI_ORG: "true",
      }),
    ).toMatchObject({
      TARGET_ENV: "production",
      MAIL_PROVIDER: "console",
      AUTH_PUBLIC_SIGNUP: true,
      MULTI_ORG: true,
    });
  });
});
