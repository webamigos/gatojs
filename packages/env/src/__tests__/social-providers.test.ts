import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  checkEnv,
  socialProviderEnvRules,
  socialProviderEnvWarnings,
  verifyEnvOnStartup,
  type EnvIssue,
  type EnvSource,
} from "../index";

const validCore = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/wa",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  MAIL_PROVIDER: "console",
};

const GOOGLE_PAIR = {
  AUTH_GOOGLE_CLIENT_ID: "google-id",
  AUTH_GOOGLE_CLIENT_SECRET: "google-secret",
};

const GITHUB_PAIR = {
  AUTH_GITHUB_CLIENT_ID: "github-id",
  AUTH_GITHUB_CLIENT_SECRET: "github-secret",
};

const GOOGLE_NOT_SET_WARNING =
  "auth.socialProviders lists google but AUTH_GOOGLE_CLIENT_ID and AUTH_GOOGLE_CLIENT_SECRET are not set: its button is hidden";

function googleRequiredIn(targetEnv: string): EnvIssue {
  return {
    name: "AUTH_GOOGLE_CLIENT_ID",
    message: `AUTH_GOOGLE_CLIENT_ID and AUTH_GOOGLE_CLIENT_SECRET are required when auth.socialProviders lists google (TARGET_ENV=${targetEnv})`,
  };
}

const GOOGLE_HALF_CONFIGURED: EnvIssue = {
  name: "AUTH_GOOGLE_CLIENT_ID",
  message:
    "social provider google is half-configured: AUTH_GOOGLE_CLIENT_ID, AUTH_GOOGLE_CLIENT_SECRET must all be set or all be omitted (missing: AUTH_GOOGLE_CLIENT_SECRET)",
};

function issuesOf(
  source: EnvSource,
  socialProviderIds?: readonly string[],
): EnvIssue[] {
  const result = checkEnv(
    { ...validCore, ...source },
    [],
    socialProviderIds === undefined ? undefined : { socialProviderIds },
  );
  return result.ok ? [] : result.issues;
}

function startupOutput(
  source: EnvSource,
  socialProviderIds?: readonly string[],
) {
  const io = {
    error: vi.fn<(message: string) => void>(),
    warn: vi.fn<(message: string) => void>(),
    exit: vi.fn<(code: number) => void>(),
  };
  verifyEnvOnStartup(
    { ...validCore, ...source },
    io,
    [],
    socialProviderIds === undefined ? undefined : { socialProviderIds },
  );
  return io;
}

function issuesFromRules(
  ids: readonly string[],
  source: Record<string, unknown>,
): EnvIssue[] {
  const rules = socialProviderEnvRules(ids);
  const result = z
    .unknown()
    .superRefine((value, ctx) => {
      for (const rule of rules) {
        rule(value as Record<string, unknown>, ctx);
      }
    })
    .safeParse(source);
  return result.success
    ? []
    : result.error.issues.map((issue) => ({
        name: issue.path.join("."),
        message: issue.message,
      }));
}

describe("checkEnv: a listed provider without keys follows TARGET_ENV", () => {
  it("TARGET_ENV=production → one issue on AUTH_GOOGLE_CLIENT_ID", () => {
    expect(issuesOf({ TARGET_ENV: "production" }, ["google"])).toEqual([
      googleRequiredIn("production"),
    ]);
  });

  it("TARGET_ENV=staging → the same issue naming staging", () => {
    expect(issuesOf({ TARGET_ENV: "staging" }, ["google"])).toEqual([
      googleRequiredIn("staging"),
    ]);
  });

  it("unset TARGET_ENV with NODE_ENV=production derives production → the issue", () => {
    expect(issuesOf({ NODE_ENV: "production" }, ["google"])).toEqual([
      googleRequiredIn("production"),
    ]);
  });

  it("blank keys in production count as unset → the issue", () => {
    expect(
      issuesOf(
        {
          TARGET_ENV: "production",
          AUTH_GOOGLE_CLIENT_ID: "  ",
          AUTH_GOOGLE_CLIENT_SECRET: "",
        },
        ["google"],
      ),
    ).toEqual([googleRequiredIn("production")]);
  });

  it("both keys set in production → no issue", () => {
    expect(
      issuesOf({ TARGET_ENV: "production", ...GOOGLE_PAIR }, ["google"]),
    ).toEqual([]);
  });

  it.each(["local", "test", "e2e", "ci"])(
    "TARGET_ENV=%s → checkEnv is ok",
    (targetEnv) => {
      const result = checkEnv({ ...validCore, TARGET_ENV: targetEnv }, [], {
        socialProviderIds: ["google"],
      });

      expect(result.ok).toBe(true);
    },
  );

  it("two listed providers missing in production → one issue each, in list order", () => {
    expect(
      issuesOf({ TARGET_ENV: "production" }, ["microsoft", "google"]),
    ).toEqual([
      {
        name: "AUTH_MICROSOFT_CLIENT_ID",
        message:
          "AUTH_MICROSOFT_CLIENT_ID and AUTH_MICROSOFT_CLIENT_SECRET are required when auth.socialProviders lists microsoft (TARGET_ENV=production)",
      },
      googleRequiredIn("production"),
    ]);
  });

  it("only the missing provider is reported when another listed one is complete", () => {
    expect(
      issuesOf({ TARGET_ENV: "production", ...GITHUB_PAIR }, [
        "github",
        "google",
      ]),
    ).toEqual([googleRequiredIn("production")]);
  });
});

describe("verifyEnvOnStartup: a listed provider without keys outside staging and production", () => {
  it.each(["local", "test", "e2e", "ci"])(
    "TARGET_ENV=%s → warns that the button is hidden, no error, no exit",
    (targetEnv) => {
      const io = startupOutput({ TARGET_ENV: targetEnv }, ["google"]);

      expect(io.warn.mock.calls).toEqual([[GOOGLE_NOT_SET_WARNING]]);
      expect(io.error).not.toHaveBeenCalled();
      expect(io.exit).not.toHaveBeenCalled();
    },
  );

  it("both keys set → no warning", () => {
    const io = startupOutput({ TARGET_ENV: "local", ...GOOGLE_PAIR }, [
      "google",
    ]);

    expect(io.warn).not.toHaveBeenCalled();
  });

  it("production without keys → the report and exit(1), not a warning", () => {
    const io = startupOutput({ TARGET_ENV: "production" }, ["google"]);

    expect(io.exit.mock.calls).toEqual([[1]]);
    expect(io.error.mock.calls[0][0]).toContain(
      "- AUTH_GOOGLE_CLIENT_ID: AUTH_GOOGLE_CLIENT_ID and AUTH_GOOGLE_CLIENT_SECRET are required when auth.socialProviders lists google (TARGET_ENV=production)",
    );
    expect(io.warn).not.toHaveBeenCalledWith(GOOGLE_NOT_SET_WARNING);
  });
});

describe("checkEnv: a half-set pair is always an error", () => {
  it.each(["local", "test", "e2e", "ci", "staging", "production"])(
    "TARGET_ENV=%s with the id set and the secret missing → the half-configured issue only",
    (targetEnv) => {
      expect(
        issuesOf(
          { TARGET_ENV: targetEnv, AUTH_GOOGLE_CLIENT_ID: "google-id" },
          ["google"],
        ),
      ).toEqual([GOOGLE_HALF_CONFIGURED]);
    },
  );

  it("the secret set and the id missing → the issue names the id as missing", () => {
    expect(
      issuesOf(
        { TARGET_ENV: "local", AUTH_GOOGLE_CLIENT_SECRET: "google-secret" },
        ["google"],
      ),
    ).toEqual([
      {
        name: "AUTH_GOOGLE_CLIENT_ID",
        message:
          "social provider google is half-configured: AUTH_GOOGLE_CLIENT_ID, AUTH_GOOGLE_CLIENT_SECRET must all be set or all be omitted (missing: AUTH_GOOGLE_CLIENT_ID)",
      },
    ]);
  });

  it("a blank secret counts as missing → the half-configured issue", () => {
    expect(
      issuesOf(
        {
          TARGET_ENV: "local",
          AUTH_GOOGLE_CLIENT_ID: "google-id",
          AUTH_GOOGLE_CLIENT_SECRET: "   ",
        },
        ["google"],
      ),
    ).toEqual([GOOGLE_HALF_CONFIGURED]);
  });

  it("a half-set pair for a provider that is not listed → no issue", () => {
    expect(
      issuesOf({ TARGET_ENV: "local", AUTH_GITHUB_CLIENT_ID: "github-id" }, [
        "google",
      ]),
    ).toEqual([]);
  });
});

describe("verifyEnvOnStartup: TARGET_ENV derived from NODE_ENV", () => {
  it("TARGET_ENV unset with NODE_ENV=development → warns that the button is hidden", () => {
    const io = startupOutput({ NODE_ENV: "development" }, ["google"]);

    expect(io.warn.mock.calls).toEqual([[GOOGLE_NOT_SET_WARNING]]);
    expect(io.exit).not.toHaveBeenCalled();
  });
});

describe("verifyEnvOnStartup: keys for a provider that is not listed", () => {
  it("a github pair while only google is listed → ok and the unlisted warning", () => {
    const io = startupOutput(
      { TARGET_ENV: "production", ...GOOGLE_PAIR, ...GITHUB_PAIR },
      ["google"],
    );

    expect(io.error).not.toHaveBeenCalled();
    expect(io.exit).not.toHaveBeenCalled();
    expect(io.warn.mock.calls).toEqual([
      [
        "AUTH_GITHUB_CLIENT_ID is set but auth.socialProviders does not list github",
      ],
    ]);
  });

  it("the github pair with nothing listed → the unlisted warning is not raised", () => {
    const io = startupOutput({ TARGET_ENV: "local", ...GITHUB_PAIR }, []);

    expect(io.warn).not.toHaveBeenCalled();
  });
});

describe("socialProviderEnvWarnings", () => {
  it("a github pair with google listed and set → the github warning only", () => {
    expect(
      socialProviderEnvWarnings({ ...GOOGLE_PAIR, ...GITHUB_PAIR }, ["google"]),
    ).toEqual([
      "AUTH_GITHUB_CLIENT_ID is set but auth.socialProviders does not list github",
    ]);
  });

  it("pairs for two unlisted built-in providers → one warning each", () => {
    expect(
      socialProviderEnvWarnings(
        {
          ...GITHUB_PAIR,
          AUTH_MICROSOFT_CLIENT_ID: "ms-id",
          AUTH_MICROSOFT_CLIENT_SECRET: "ms-secret",
        },
        ["google"],
      ).sort(),
    ).toEqual([
      "AUTH_GITHUB_CLIENT_ID is set but auth.socialProviders does not list github",
      "AUTH_MICROSOFT_CLIENT_ID is set but auth.socialProviders does not list microsoft",
    ]);
  });

  it("an AUTH_ variable that is not a built-in provider id → no warning", () => {
    expect(
      socialProviderEnvWarnings(
        { AUTH_FOOBAR_CLIENT_ID: "x", AUTH_FOOBAR_CLIENT_SECRET: "y" },
        ["google"],
      ),
    ).toEqual([]);
  });

  it("AUTH_PUBLIC_SIGNUP and other AUTH_ variables → no warning", () => {
    expect(
      socialProviderEnvWarnings({ AUTH_PUBLIC_SIGNUP: "true" }, ["google"]),
    ).toEqual([]);
  });

  it("a blank unlisted pair → no warning", () => {
    expect(
      socialProviderEnvWarnings(
        { AUTH_GITHUB_CLIENT_ID: " ", AUTH_GITHUB_CLIENT_SECRET: "" },
        ["google"],
      ),
    ).toEqual([]);
  });

  it("listed but missing with TARGET_ENV=local → the hidden-button warning", () => {
    expect(
      socialProviderEnvWarnings({ TARGET_ENV: "local" }, ["google"]),
    ).toEqual([GOOGLE_NOT_SET_WARNING]);
  });

  it("listed but missing with TARGET_ENV=production → no warning, because it is an error", () => {
    expect(
      socialProviderEnvWarnings({ TARGET_ENV: "production" }, ["google"]),
    ).toEqual([]);
  });

  it("listed but missing with TARGET_ENV=staging → no warning, because it is an error", () => {
    expect(
      socialProviderEnvWarnings({ TARGET_ENV: "staging" }, ["google"]),
    ).toEqual([]);
  });

  it("hidden-button warnings come before unlisted-provider warnings", () => {
    expect(
      socialProviderEnvWarnings({ TARGET_ENV: "local", ...GITHUB_PAIR }, [
        "google",
      ]),
    ).toEqual([
      GOOGLE_NOT_SET_WARNING,
      "AUTH_GITHUB_CLIENT_ID is set but auth.socialProviders does not list github",
    ]);
  });

  it("an unrecognised TARGET_ENV with a listed provider missing → no warning", () => {
    expect(
      socialProviderEnvWarnings({ TARGET_ENV: "bogus" }, ["google"]),
    ).toEqual([]);
  });

  it("an empty list → no warning even with a github pair", () => {
    expect(socialProviderEnvWarnings(GITHUB_PAIR, [])).toEqual([]);
  });
});

describe("socialProviderEnvRules", () => {
  it("an empty list → no rules", () => {
    expect(socialProviderEnvRules([])).toEqual([]);
  });

  it("two ids → rules that pass on complete pairs", () => {
    expect(
      issuesFromRules(["google", "github"], {
        TARGET_ENV: "production",
        ...GOOGLE_PAIR,
        ...GITHUB_PAIR,
      }),
    ).toEqual([]);
  });

  it("github half-set, google complete → one issue labelled social provider github", () => {
    expect(
      issuesFromRules(["google", "github"], {
        ...GOOGLE_PAIR,
        AUTH_GITHUB_CLIENT_SECRET: "github-secret",
      }),
    ).toEqual([
      {
        name: "AUTH_GITHUB_CLIENT_ID",
        message:
          "social provider github is half-configured: AUTH_GITHUB_CLIENT_ID, AUTH_GITHUB_CLIENT_SECRET must all be set or all be omitted (missing: AUTH_GITHUB_CLIENT_ID)",
      },
    ]);
  });

  it("listed and missing in staging → the required issue", () => {
    expect(issuesFromRules(["google"], { TARGET_ENV: "staging" })).toEqual([
      googleRequiredIn("staging"),
    ]);
  });

  it("listed and missing in local → no issue", () => {
    expect(issuesFromRules(["google"], { TARGET_ENV: "local" })).toEqual([]);
  });
});

describe("checkEnv: projects without providers see nothing new", () => {
  it("socialProviderIds omitted in production with a github pair → no issue", () => {
    expect(issuesOf({ TARGET_ENV: "production", ...GITHUB_PAIR })).toEqual([]);
  });

  it("socialProviderIds [] in production → no issue", () => {
    expect(issuesOf({ TARGET_ENV: "production" }, [])).toEqual([]);
  });

  it("options without socialProviderIds → no issue", () => {
    const result = checkEnv({ ...validCore, TARGET_ENV: "production" }, [], {});

    expect(result.ok).toBe(true);
  });

  it("verifyEnvOnStartup with ids omitted and a github pair → no warning", () => {
    const io = startupOutput({ TARGET_ENV: "local", ...GITHUB_PAIR });

    expect(io.warn).not.toHaveBeenCalled();
  });

  it("verifyEnvOnStartup with [] and a half-set github pair → no warning and no exit", () => {
    const io = startupOutput(
      { TARGET_ENV: "local", AUTH_GITHUB_CLIENT_ID: "github-id" },
      [],
    );

    expect(io.warn).not.toHaveBeenCalled();
    expect(io.exit).not.toHaveBeenCalled();
  });
});

describe("blank values count as unset", () => {
  test.prop([
    fc.constantFrom("", " ", "  ", "\t", " \t "),
    fc.constantFrom("", " ", "  ", "\t", " \t "),
  ])(
    "any blank id and secret in local → ok and the hidden-button warning",
    (blankId, blankSecret) => {
      const source = {
        TARGET_ENV: "local",
        AUTH_GOOGLE_CLIENT_ID: blankId,
        AUTH_GOOGLE_CLIENT_SECRET: blankSecret,
      };

      expect(issuesOf(source, ["google"])).toEqual([]);
      expect(startupOutput(source, ["google"]).warn.mock.calls).toEqual([
        [GOOGLE_NOT_SET_WARNING],
      ]);
    },
  );
});
