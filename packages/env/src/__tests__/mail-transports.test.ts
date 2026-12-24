import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  checkEnv,
  CORE_ENV_NAMES,
  createEnv,
  envWarnings,
  MAIL_PROVIDERS,
  MAIL_TRANSPORT_ID_PATTERN,
  mailTransportRules,
  MODULE_MAIL_TRANSPORT_HINTS,
  parseEnv,
  resolveMailConfig,
  verifyEnvOnStartup,
  type EnvIssue,
  type EnvSource,
  type MailEnvOptions,
  type MailTransportDescriptor,
} from "../index";

const base = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/wa",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
};

const SES: MailTransportDescriptor = {
  id: "ses",
  module: "mail-ses",
  enabled: true,
};
const RESEND: MailTransportDescriptor = {
  id: "resend",
  module: "mail-resend",
  enabled: true,
  detectFrom: "RESEND_API_KEY",
};
const SES_OFF: MailTransportDescriptor = { ...SES, enabled: false };
const ACME: MailTransportDescriptor = {
  id: "ses",
  module: "acme-mail",
  enabled: true,
};
const POSTMARK: MailTransportDescriptor = {
  id: "postmark",
  module: "acme-postmark",
  enabled: true,
  detectFrom: "POSTMARK_TOKEN",
};

const ID_PATTERN_MESSAGE =
  'must be a mail transport id: lowercase letters, digits and "-", 2 to 32 characters, starting with a letter';

const NO_PROVIDER_IN_PRODUCTION =
  "no mail provider configured for production: set SMTP_HOST, SMTP_URL or RESEND_API_KEY, or MAIL_PROVIDER=console to send no mail";

const resendModuleEnv = z
  .object({ RESEND_API_KEY: z.string().optional() })
  .transform(({ RESEND_API_KEY }) => ({ RESEND_API_KEY }));

function check(
  source: EnvSource,
  mailTransports?: readonly MailTransportDescriptor[],
) {
  return checkEnv(
    { ...base, ...source },
    [],
    mailTransports === undefined ? undefined : { mailTransports },
  );
}

function issuesOf(
  source: EnvSource,
  mailTransports?: readonly MailTransportDescriptor[],
): EnvIssue[] {
  const result = check(source, mailTransports);
  return result.ok ? [] : result.issues;
}

function mailEnv(values: Record<string, unknown>) {
  return {
    MAIL_PROVIDER: undefined,
    SMTP_URL: undefined,
    SMTP_HOST: undefined,
    SMTP_PORT: 587,
    SMTP_USER: undefined,
    SMTP_PASS: undefined,
    SMTP_SECURE: false,
    ...values,
  };
}

describe("explicit MAIL_PROVIDER with module transports", () => {
  it("an enabled transport id passes the check and resolves to that transport", () => {
    const options: MailEnvOptions = { mailTransports: [SES] };
    const result = checkEnv({ ...base, MAIL_PROVIDER: "ses" }, [], options);

    expect(result).toMatchObject({ ok: true });
    expect(
      resolveMailConfig(
        parseEnv({ ...base, MAIL_PROVIDER: "ses" }, [], options),
        options,
      ),
    ).toStrictEqual({ provider: "transport", id: "ses" });
  });

  it("a padded, upper-case transport id is trimmed and lowercased before matching", () => {
    const options: MailEnvOptions = { mailTransports: [SES] };

    expect(check({ MAIL_PROVIDER: " SES " }, [SES])).toMatchObject({
      ok: true,
    });
    expect(
      resolveMailConfig(
        parseEnv({ ...base, MAIL_PROVIDER: " SES " }, [], options),
        options,
      ),
    ).toStrictEqual({ provider: "transport", id: "ses" });
  });

  it("parseEnv keeps the normalized transport id in MAIL_PROVIDER", () => {
    expect(
      parseEnv({ ...base, MAIL_PROVIDER: " SES " }, [], {
        mailTransports: [SES],
      }).MAIL_PROVIDER,
    ).toBe("ses");
  });

  it("explicit MAIL_PROVIDER=ses wins over a set RESEND_API_KEY", () => {
    expect(
      check({ MAIL_PROVIDER: "ses", RESEND_API_KEY: "re_1" }, [SES, RESEND]),
    ).toMatchObject({ ok: true });
    expect(
      resolveMailConfig(
        mailEnv({ MAIL_PROVIDER: "ses", RESEND_API_KEY: "re_1" }),
        { mailTransports: [SES, RESEND] },
      ),
    ).toStrictEqual({ provider: "transport", id: "ses" });
  });
});

describe("unknown MAIL_PROVIDER and suggestions", () => {
  it("a typo within one edit of an enabled transport → unknown, with the known list and a suggestion", () => {
    expect(check({ MAIL_PROVIDER: "sess" }, [SES, RESEND])).toStrictEqual({
      ok: false,
      issues: [
        {
          name: "MAIL_PROVIDER",
          message:
            'unknown mail provider; known: smtp, console, ses, resend (did you mean "ses"?)',
        },
      ],
    });
  });

  it("a value far from every id → unknown, without a suggestion", () => {
    expect(issuesOf({ MAIL_PROVIDER: "postmark" }, [SES])).toEqual([
      {
        name: "MAIL_PROVIDER",
        message: "unknown mail provider; known: smtp, console, ses",
      },
    ]);
  });

  it('"smpt" is two edits from a built-in id → suggests "smtp"', () => {
    expect(issuesOf({ MAIL_PROVIDER: "smpt" }, [])).toEqual([
      {
        name: "MAIL_PROVIDER",
        message:
          'unknown mail provider; known: smtp, console (did you mean "smtp"?)',
      },
    ]);
  });

  it("two inserted characters still get a suggestion", () => {
    expect(issuesOf({ MAIL_PROVIDER: "sesxy" }, [SES])).toEqual([
      {
        name: "MAIL_PROVIDER",
        message:
          'unknown mail provider; known: smtp, console, ses (did you mean "ses"?)',
      },
    ]);
  });

  it("a value one edit from two transports → suggests the one listed first", () => {
    expect(
      issuesOf({ MAIL_PROVIDER: "sas" }, [
        SES,
        { id: "sns", module: "acme-sns", enabled: true },
      ]),
    ).toEqual([
      {
        name: "MAIL_PROVIDER",
        message:
          'unknown mail provider; known: smtp, console, ses, sns (did you mean "ses"?)',
      },
    ]);
  });

  it("the tie follows the declared order, not the alphabet", () => {
    expect(
      issuesOf({ MAIL_PROVIDER: "sas" }, [
        { id: "sns", module: "acme-sns", enabled: true },
        SES,
      ]),
    ).toEqual([
      {
        name: "MAIL_PROVIDER",
        message:
          'unknown mail provider; known: smtp, console, sns, ses (did you mean "sns"?)',
      },
    ]);
  });

  it("three edits from every id → no suggestion", () => {
    expect(issuesOf({ MAIL_PROVIDER: "sxyz" }, [SES])).toEqual([
      {
        name: "MAIL_PROVIDER",
        message: "unknown mail provider; known: smtp, console, ses",
      },
    ]);
  });
});

describe("disabled and missing transport modules", () => {
  it("a transport whose module is disabled is not known: the issue names the module", () => {
    expect(check({ MAIL_PROVIDER: "ses" }, [SES_OFF])).toStrictEqual({
      ok: false,
      issues: [
        {
          name: "MAIL_PROVIDER",
          message:
            'mail transport "ses" comes from module "mail-ses", which is disabled',
        },
      ],
    });
  });

  it("a disabled transport does not matter while MAIL_PROVIDER is unset", () => {
    expect(check({}, [SES_OFF])).toMatchObject({ ok: true });
  });

  it("MAIL_PROVIDER=resend without the option → run npm run gato -- add mail-resend", () => {
    expect(issuesOf({ MAIL_PROVIDER: "resend" })).toEqual([
      {
        name: "MAIL_PROVIDER",
        message:
          'mail transport "resend" is provided by module "mail-resend"; run npm run gato -- add mail-resend',
      },
    ]);
  });

  it("MAIL_PROVIDER=ses with an empty transport list → run npm run gato -- add mail-ses", () => {
    expect(issuesOf({ MAIL_PROVIDER: "ses" }, [])).toEqual([
      {
        name: "MAIL_PROVIDER",
        message:
          'mail transport "ses" is provided by module "mail-ses"; run npm run gato -- add mail-ses',
      },
    ]);
  });
});

describe("duplicate transport ids", () => {
  it.each([
    ["unset", {}],
    ["the duplicated id", { MAIL_PROVIDER: "ses" }],
    ["smtp", { MAIL_PROVIDER: "smtp", SMTP_URL: "smtp://localhost:1025" }],
  ])(
    "two enabled modules declaring the same id fail with MAIL_PROVIDER %s",
    (_, source) => {
      expect(issuesOf(source, [SES, ACME])).toEqual([
        {
          name: "MAIL_PROVIDER",
          message:
            'mail transport id "ses" is declared by modules "mail-ses" and "acme-mail"',
        },
      ]);
    },
  );

  it("a disabled second declaration is not a duplicate", () => {
    expect(
      check({ MAIL_PROVIDER: "ses" }, [SES, { ...ACME, enabled: false }]),
    ).toMatchObject({ ok: true });
  });

  it("a disabled first declaration is not a duplicate and the enabled one is used", () => {
    const options: MailEnvOptions = { mailTransports: [SES_OFF, ACME] };

    expect(check({ MAIL_PROVIDER: "ses" }, [SES_OFF, ACME])).toMatchObject({
      ok: true,
    });
    expect(
      resolveMailConfig(mailEnv({ MAIL_PROVIDER: "ses" }), options),
    ).toStrictEqual({ provider: "transport", id: "ses" });
  });

  it("mailTransportRules on its own reports the duplicate on an empty env", () => {
    const schema = z
      .unknown()
      .superRefine((source, ctx) =>
        mailTransportRules({ mailTransports: [SES, ACME] })(
          source as Record<string, unknown>,
          ctx,
        ),
      );

    expect(
      schema
        .safeParse({})
        .error?.issues.map(({ path, message }) => ({ path, message })),
    ).toEqual([
      {
        path: ["MAIL_PROVIDER"],
        message:
          'mail transport id "ses" is declared by modules "mail-ses" and "acme-mail"',
      },
    ]);
  });
});

describe("transport id format", () => {
  it.each(["SES!", "s", "1ses", "ses_mail"])(
    "MAIL_PROVIDER %j → the id format issue only",
    (value) => {
      expect(check({ MAIL_PROVIDER: value })).toStrictEqual({
        ok: false,
        issues: [{ name: "MAIL_PROVIDER", message: ID_PATTERN_MESSAGE }],
      });
    },
  );

  it("a 33-character id → the id format issue, even when a descriptor declares it", () => {
    const longId = "abbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    expect(longId).toHaveLength(33);

    expect(
      issuesOf({ MAIL_PROVIDER: longId }, [
        { id: longId, module: "acme-long", enabled: true },
      ]),
    ).toEqual([{ name: "MAIL_PROVIDER", message: ID_PATTERN_MESSAGE }]);
  });

  it("a 32-character id registered as a descriptor → ok", () => {
    const longestId = "abbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    expect(longestId).toHaveLength(32);

    expect(
      check({ MAIL_PROVIDER: longestId }, [
        { id: longestId, module: "acme-long", enabled: true },
      ]),
    ).toMatchObject({ ok: true });
  });

  it("a 2-character id registered as a descriptor → ok", () => {
    expect(
      check({ MAIL_PROVIDER: "ab" }, [
        { id: "ab", module: "acme-short", enabled: true },
      ]),
    ).toMatchObject({ ok: true });
  });

  it.each([
    ["ab", true],
    ["ses", true],
    ["a-1", true],
    ["abbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", true],
    ["a", false],
    ["abbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", false],
    ["1a", false],
    ["-ab", false],
    ["Ses", false],
    ["s_s", false],
    ["ses!", false],
    [" ses", false],
  ])("MAIL_TRANSPORT_ID_PATTERN on %j → %j", (value, expected) => {
    expect(MAIL_TRANSPORT_ID_PATTERN.test(value)).toBe(expected);
  });
});

describe("detection when MAIL_PROVIDER is unset", () => {
  it("SMTP_URL and RESEND_API_KEY with the Resend module → SMTP wins", () => {
    expect(
      check({ SMTP_URL: "smtp://localhost:1025", RESEND_API_KEY: "re_1" }, [
        RESEND,
      ]),
    ).toMatchObject({ ok: true });
    expect(
      resolveMailConfig(
        mailEnv({ SMTP_URL: "smtp://localhost:1025", RESEND_API_KEY: "re_1" }),
        { mailTransports: [RESEND] },
      ),
    ).toStrictEqual({ provider: "smtp", transport: "smtp://localhost:1025" });
  });

  it("only RESEND_API_KEY with the Resend module → the resend transport", () => {
    expect(check({ RESEND_API_KEY: "re_1" }, [RESEND])).toMatchObject({
      ok: true,
    });
    expect(
      resolveMailConfig(mailEnv({ RESEND_API_KEY: "re_1" }), {
        mailTransports: [RESEND],
      }),
    ).toStrictEqual({ provider: "transport", id: "resend" });
  });

  it("only RESEND_API_KEY, parsed with the module's own schema → the resend transport", () => {
    const options: MailEnvOptions = { mailTransports: [RESEND] };
    const parsed = parseEnv(
      { ...base, RESEND_API_KEY: "re_1" },
      [resendModuleEnv],
      options,
    );

    expect(resolveMailConfig(parsed, options)).toStrictEqual({
      provider: "transport",
      id: "resend",
    });
  });

  it("nothing set → console, not explicit", () => {
    expect(
      resolveMailConfig(mailEnv({}), { mailTransports: [RESEND, SES] }),
    ).toStrictEqual({ provider: "console", explicit: false });
  });

  it("a transport without detectFrom is never detected", () => {
    expect(
      resolveMailConfig(mailEnv({ SES_REGION: "eu-west-1" }), {
        mailTransports: [SES],
      }),
    ).toStrictEqual({ provider: "console", explicit: false });
  });

  it("the detection variable of a disabled transport does not select it", () => {
    expect(
      resolveMailConfig(mailEnv({ RESEND_API_KEY: "re_1" }), {
        mailTransports: [{ ...RESEND, enabled: false }],
      }),
    ).toStrictEqual({ provider: "console", explicit: false });
  });

  it("a blank detection variable does not select its transport", () => {
    expect(check({ RESEND_API_KEY: "   " }, [RESEND])).toMatchObject({
      ok: true,
    });
    expect(
      resolveMailConfig(mailEnv({ RESEND_API_KEY: "   " }), {
        mailTransports: [RESEND],
      }),
    ).toStrictEqual({ provider: "console", explicit: false });
  });
});

describe("detection without the transport module", () => {
  it("only RESEND_API_KEY with an empty transport list → the key is read by a module that is not installed", () => {
    expect(check({ RESEND_API_KEY: "re_1" }, [])).toStrictEqual({
      ok: false,
      issues: [
        {
          name: "RESEND_API_KEY",
          message:
            'RESEND_API_KEY is read by module "mail-resend", which is not installed; run npm run gato -- add mail-resend',
        },
      ],
    });
  });

  it("only RESEND_API_KEY with other transports but not Resend → the key is read by a module that is not installed", () => {
    expect(issuesOf({ RESEND_API_KEY: "re_1" }, [SES])).toEqual([
      {
        name: "RESEND_API_KEY",
        message:
          'RESEND_API_KEY is read by module "mail-resend", which is not installed; run npm run gato -- add mail-resend',
      },
    ]);
  });

  it("only RESEND_API_KEY with the Resend module disabled → the key is read by a disabled module", () => {
    expect(
      issuesOf({ RESEND_API_KEY: "re_1" }, [{ ...RESEND, enabled: false }]),
    ).toEqual([
      {
        name: "RESEND_API_KEY",
        message:
          'RESEND_API_KEY is read by module "mail-resend", which is disabled',
      },
    ]);
  });

  it("RESEND_API_KEY and SMTP_URL without the module → ok, SMTP selected", () => {
    expect(
      check({ RESEND_API_KEY: "re_1", SMTP_URL: "smtp://localhost:1025" }, []),
    ).toMatchObject({ ok: true });
    expect(
      resolveMailConfig(
        mailEnv({ RESEND_API_KEY: "re_1", SMTP_URL: "smtp://localhost:1025" }),
        { mailTransports: [] },
      ),
    ).toStrictEqual({ provider: "smtp", transport: "smtp://localhost:1025" });
  });

  it("production with only RESEND_API_KEY and no module → the module issue, not the production line", () => {
    expect(
      issuesOf({ TARGET_ENV: "production", RESEND_API_KEY: "re_1" }, []),
    ).toEqual([
      {
        name: "RESEND_API_KEY",
        message:
          'RESEND_API_KEY is read by module "mail-resend", which is not installed; run npm run gato -- add mail-resend',
      },
    ]);
  });

  it("production with only RESEND_API_KEY and the Resend module → ok", () => {
    expect(
      check({ TARGET_ENV: "production", RESEND_API_KEY: "re_1" }, [RESEND]),
    ).toMatchObject({ ok: true });
  });
});

describe("ambiguous detection", () => {
  it("two enabled transports whose detection variables are both set → set MAIL_PROVIDER", () => {
    expect(
      check({ RESEND_API_KEY: "re_1", POSTMARK_TOKEN: "pm_1" }, [
        RESEND,
        POSTMARK,
      ]),
    ).toStrictEqual({
      ok: false,
      issues: [
        {
          name: "MAIL_PROVIDER",
          message:
            "set MAIL_PROVIDER: RESEND_API_KEY (resend) and POSTMARK_TOKEN (postmark) both select a mail transport",
        },
      ],
    });
  });

  it("an explicit MAIL_PROVIDER settles it", () => {
    expect(
      check(
        {
          MAIL_PROVIDER: "postmark",
          RESEND_API_KEY: "re_1",
          POSTMARK_TOKEN: "pm_1",
        },
        [RESEND, POSTMARK],
      ),
    ).toMatchObject({ ok: true });
    expect(
      resolveMailConfig(
        mailEnv({
          MAIL_PROVIDER: "postmark",
          RESEND_API_KEY: "re_1",
          POSTMARK_TOKEN: "pm_1",
        }),
        { mailTransports: [RESEND, POSTMARK] },
      ),
    ).toStrictEqual({ provider: "transport", id: "postmark" });
  });
});

describe("production and staging rules", () => {
  it("production with only an enabled project transport's detection variable → ok", () => {
    expect(
      check({ TARGET_ENV: "production", POSTMARK_TOKEN: "pm_1" }, [POSTMARK]),
    ).toMatchObject({ ok: true });
  });

  it("production with the project transport enabled but its variable blank → the unchanged production line", () => {
    expect(
      check({ TARGET_ENV: "production", POSTMARK_TOKEN: "  " }, [POSTMARK]),
    ).toStrictEqual({
      ok: false,
      issues: [{ name: "MAIL_PROVIDER", message: NO_PROVIDER_IN_PRODUCTION }],
    });
  });

  it("production with only the detection variable of a disabled project transport → no ok from it", () => {
    expect(
      check({ TARGET_ENV: "production", POSTMARK_TOKEN: "pm_1" }, [
        { ...POSTMARK, enabled: false },
      ]),
    ).toMatchObject({ ok: false });
  });

  it("production with nothing set → the unchanged production line", () => {
    expect(check({ TARGET_ENV: "production" }, [SES])).toStrictEqual({
      ok: false,
      issues: [{ name: "MAIL_PROVIDER", message: NO_PROVIDER_IN_PRODUCTION }],
    });
  });

  it("production with MAIL_PROVIDER=ses and the SES module → ok", () => {
    expect(
      check({ TARGET_ENV: "production", MAIL_PROVIDER: "ses" }, [SES]),
    ).toMatchObject({ ok: true });
  });

  it("staging with nothing set → the staging warning", () => {
    expect(envWarnings({ TARGET_ENV: "staging" })).toEqual([
      "no mail provider configured for staging: mail is only logged",
    ]);
  });

  it("staging with MAIL_PROVIDER=ses and the SES module → no warning", () => {
    expect(
      envWarnings(
        { TARGET_ENV: "staging", MAIL_PROVIDER: "ses" },
        { mailTransports: [SES] },
      ),
    ).toEqual([]);
  });
});

describe("built-in providers keep their behavior next to module transports", () => {
  it("MAIL_PROVIDER=smtp without host or URL → issue on SMTP_HOST", () => {
    expect(issuesOf({ MAIL_PROVIDER: "smtp" }, [SES])).toEqual([
      {
        name: "SMTP_HOST",
        message:
          'SMTP_HOST or SMTP_URL is required when MAIL_PROVIDER is "smtp"',
      },
    ]);
  });

  it("MAIL_PROVIDER=console → console, explicit", () => {
    expect(
      resolveMailConfig(mailEnv({ MAIL_PROVIDER: "console" }), {
        mailTransports: [SES],
      }),
    ).toStrictEqual({ provider: "console", explicit: true });
  });

  it("MAIL_PROVIDER=smtp with SMTP_URL and the Resend key set → smtp", () => {
    expect(
      resolveMailConfig(
        mailEnv({
          MAIL_PROVIDER: "smtp",
          SMTP_URL: "smtp://localhost:1025",
          RESEND_API_KEY: "re_1",
        }),
        { mailTransports: [RESEND] },
      ),
    ).toStrictEqual({ provider: "smtp", transport: "smtp://localhost:1025" });
  });
});

describe("exported constants", () => {
  it("MAIL_PROVIDERS lists only smtp and console", () => {
    expect(MAIL_PROVIDERS).toEqual(["smtp", "console"]);
  });

  it("CORE_ENV_NAMES does not contain RESEND_API_KEY", () => {
    expect(CORE_ENV_NAMES).not.toContain("RESEND_API_KEY");
  });

  it("MODULE_MAIL_TRANSPORT_HINTS names the Resend and SES modules", () => {
    expect(MODULE_MAIL_TRANSPORT_HINTS).toEqual([
      { id: "resend", module: "mail-resend", detectFrom: "RESEND_API_KEY" },
      { id: "ses", module: "mail-ses" },
    ]);
  });
});

describe("createEnv and verifyEnvOnStartup pass the transports on", () => {
  function stubBase() {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("TARGET_ENV", undefined);
    vi.stubEnv("DATABASE_URL", base.DATABASE_URL);
    vi.stubEnv("BETTER_AUTH_SECRET", base.BETTER_AUTH_SECRET);
    vi.stubEnv("APP_URL", base.APP_URL);
    vi.stubEnv("EMAIL_FROM", base.EMAIL_FROM);
    vi.stubEnv("SMTP_URL", undefined);
    vi.stubEnv("SMTP_HOST", undefined);
    vi.stubEnv("SMTP_PORT", undefined);
    vi.stubEnv("SMTP_USER", undefined);
    vi.stubEnv("SMTP_PASS", undefined);
    vi.stubEnv("SMTP_SECURE", undefined);
    vi.stubEnv("RESEND_API_KEY", undefined);
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", undefined);
  }

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("createEnv with the SES transport reads MAIL_PROVIDER=ses", () => {
    stubBase();
    vi.stubEnv("MAIL_PROVIDER", "ses");

    expect(createEnv([], { mailTransports: [SES] }).MAIL_PROVIDER).toBe("ses");
  });

  it("createEnv with a typo throws the unknown provider issue on first read", () => {
    stubBase();
    vi.stubEnv("MAIL_PROVIDER", "sess");
    const env = createEnv([], { mailTransports: [SES] });

    expect(() => env.MAIL_PROVIDER).toThrow(Error);
    expect(() => env.MAIL_PROVIDER).toThrow(
      'unknown mail provider; known: smtp, console, ses (did you mean "ses"?)',
    );
  });

  it("verifyEnvOnStartup with a typo prints the report and exits with 1", () => {
    const io = {
      error: vi.fn<(message: string) => void>(),
      warn: vi.fn<(message: string) => void>(),
      exit: vi.fn<(code: number) => void>(),
    };

    verifyEnvOnStartup({ ...base, MAIL_PROVIDER: "sess" }, io, [], {
      mailTransports: [SES],
    });

    expect(io.error.mock.calls).toEqual([
      [
        'Invalid environment variables (1):\n- MAIL_PROVIDER: unknown mail provider; known: smtp, console, ses (did you mean "ses"?)',
      ],
    ]);
    expect(io.exit.mock.calls).toEqual([[1]]);
  });

  it("verifyEnvOnStartup with an enabled transport prints nothing and does not exit", () => {
    const io = {
      error: vi.fn<(message: string) => void>(),
      warn: vi.fn<(message: string) => void>(),
      exit: vi.fn<(code: number) => void>(),
    };

    verifyEnvOnStartup({ ...base, MAIL_PROVIDER: "ses" }, io, [], {
      mailTransports: [SES],
    });

    expect(io.error).not.toHaveBeenCalled();
    expect(io.exit).not.toHaveBeenCalled();
  });
});

describe("properties", () => {
  const transportId = fc
    .stringMatching(/^[a-z][a-z0-9-]{1,31}$/)
    .filter((id) => id !== "smtp" && id !== "console");

  test.prop([transportId])(
    "any valid id registered as an enabled transport and set as MAIL_PROVIDER resolves to that transport",
    (id) => {
      const options: MailEnvOptions = {
        mailTransports: [{ id, module: "acme-mail", enabled: true }],
      };
      const parsed = parseEnv({ ...base, MAIL_PROVIDER: id }, [], options);

      expect(resolveMailConfig(parsed, options)).toStrictEqual({
        provider: "transport",
        id,
      });
    },
  );

  test.prop([transportId])(
    "any valid id that no enabled transport declares is reported once on MAIL_PROVIDER",
    (id) => {
      expect(
        issuesOf({ MAIL_PROVIDER: id }, [
          { id, module: "acme-mail", enabled: false },
        ]).map(({ name }) => name),
      ).toEqual(["MAIL_PROVIDER"]);
    },
  );

  test.prop([
    fc
      .string({ minLength: 1, maxLength: 40 })
      .filter((value) => value.trim() !== "")
      .filter(
        (value) => !/^[a-z][a-z0-9-]{1,31}$/.test(value.trim().toLowerCase()),
      ),
  ])(
    "any non-blank value that is not a transport id after trimming and lowercasing → the id format issue",
    (value) => {
      expect(issuesOf({ MAIL_PROVIDER: value }, [SES])).toEqual([
        { name: "MAIL_PROVIDER", message: ID_PATTERN_MESSAGE },
      ]);
    },
  );
});
