import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type { ModuleDef } from "../define-module";
import {
  applyGatoConfig,
  defineGatoConfig,
  GatoConfigError,
  gatoConfigProblems,
  type GatoConfig,
} from "../gato-config";
import {
  authProblems,
  resolveAuthSettings,
  SOCIAL_PROVIDER_IDS,
  socialProviderEnvNames,
  type GatoAuth,
} from "../gato-config-auth";

function withAuth(auth: unknown): GatoConfig {
  return { auth } as GatoConfig;
}

function withProviders(...providers: unknown[]): GatoConfig {
  return withAuth({ socialProviders: providers });
}

function problemsOf(run: () => unknown): readonly string[] {
  try {
    run();
  } catch (error) {
    if (error instanceof GatoConfigError) {
      return error.problems;
    }
    throw error;
  }
  return [];
}

function dashboardModule(): ModuleDef {
  return {
    key: "dashboard",
    nav: [
      {
        id: "dashboard.home",
        href: "/dashboard",
        labelKey: "nav",
        icon: "layout-dashboard",
        order: 10,
      },
    ],
    routePrefixes: ["/dashboard"],
  };
}

describe("resolveAuthSettings: defaults", () => {
  it("an empty config resolves to the documented defaults", () => {
    expect(resolveAuthSettings({})).toEqual({
      passwordMinLength: 8,
      passwordEnabled: true,
      sessionExpiresInSeconds: 604800,
      sessionUpdateAgeSeconds: 86400,
      organizationMemberLimit: 10000,
      emailVerification: "off",
      socialProviders: [],
      socialSignInForSuperadmin: false,
      magicLink: null,
      twoFactorEnabled: false,
    });
  });

  it("an empty auth block resolves to the same defaults", () => {
    expect(resolveAuthSettings({ auth: {} })).toEqual({
      passwordMinLength: 8,
      passwordEnabled: true,
      sessionExpiresInSeconds: 604800,
      sessionUpdateAgeSeconds: 86400,
      organizationMemberLimit: 10000,
      emailVerification: "off",
      socialProviders: [],
      socialSignInForSuperadmin: false,
      magicLink: null,
      twoFactorEnabled: false,
    });
  });
});

describe("resolveAuthSettings: explicit values", () => {
  it("converts days and hours to seconds and keeps the rest", () => {
    expect(
      resolveAuthSettings({
        auth: {
          password: { minLength: 12 },
          session: { expiresInDays: 14, refreshAfterHours: 12 },
          emailVerification: "required",
        },
      }),
    ).toEqual({
      passwordMinLength: 12,
      passwordEnabled: true,
      sessionExpiresInSeconds: 1209600,
      sessionUpdateAgeSeconds: 43200,
      organizationMemberLimit: 10000,
      emailVerification: "required",
      socialProviders: [],
      socialSignInForSuperadmin: false,
      magicLink: null,
      twoFactorEnabled: false,
    });
  });

  it("setting only the password length leaves the session defaults", () => {
    const settings = resolveAuthSettings({
      auth: { password: { minLength: 20 } },
    });
    expect(settings.passwordMinLength).toBe(20);
    expect(settings.sessionExpiresInSeconds).toBe(604800);
    expect(settings.sessionUpdateAgeSeconds).toBe(86400);
  });

  it("setting only the session length keeps the default refresh age", () => {
    const settings = resolveAuthSettings({
      auth: { session: { expiresInDays: 30 } },
    });
    expect(settings.sessionExpiresInSeconds).toBe(2592000);
    expect(settings.sessionUpdateAgeSeconds).toBe(86400);
  });

  it("passes the providers and the superadmin switch through", () => {
    expect(
      resolveAuthSettings({
        auth: {
          socialProviders: [{ id: "github" }, { id: "gitlab", label: "GL" }],
          socialSignInForSuperadmin: true,
        },
      }),
    ).toMatchObject({
      socialProviders: [{ id: "github" }, { id: "gitlab", label: "GL" }],
      socialSignInForSuperadmin: true,
    });
  });
});

describe("resolveAuthSettings: organizationMemberLimit", () => {
  it.each([
    [undefined, 10000],
    [25, 25],
    [1, 1],
    [1000000, 1000000],
  ])("%s resolves to %i", (organizationMemberLimit, expected) => {
    expect(
      resolveAuthSettings({ auth: { organizationMemberLimit } })
        .organizationMemberLimit,
    ).toBe(expected);
  });
});

describe("authProblems: valid", () => {
  it("a config without auth has no problems", () => {
    expect(authProblems({})).toEqual([]);
  });

  it("an empty auth block has no problems", () => {
    expect(authProblems({ auth: {} })).toEqual([]);
  });

  it("a full valid example has no problems", () => {
    expect(
      authProblems({
        auth: {
          password: { minLength: 12 },
          session: { expiresInDays: 14, refreshAfterHours: 12 },
          emailVerification: "required",
          socialProviders: [
            {
              id: "google",
              hostedDomain: "example.com",
              prompt: "select_account",
              scopes: ["openid", "email"],
            },
            { id: "microsoft", tenantId: "organizations" },
            { id: "github", label: "Code" },
            { id: "gitlab", label: "GitLab", disableSignUp: true },
          ],
          socialSignInForSuperadmin: true,
        },
      }),
    ).toEqual([]);
  });
});

describe("authProblems: password.minLength", () => {
  const line = (value: string) =>
    `auth.password.minLength: must be an integer from 8 to 128: ${value}`;

  it("rejects 7", () => {
    expect(authProblems(withAuth({ password: { minLength: 7 } }))).toEqual([
      line("7"),
    ]);
  });

  it("rejects 129", () => {
    expect(authProblems(withAuth({ password: { minLength: 129 } }))).toEqual([
      line("129"),
    ]);
  });

  it("rejects 12.5", () => {
    expect(authProblems(withAuth({ password: { minLength: 12.5 } }))).toEqual([
      line("12.5"),
    ]);
  });

  it("accepts 8 and 128", () => {
    expect(authProblems(withAuth({ password: { minLength: 8 } }))).toEqual([]);
    expect(authProblems(withAuth({ password: { minLength: 128 } }))).toEqual(
      [],
    );
  });
});

describe("authProblems: session", () => {
  it("rejects expiresInDays 0", () => {
    expect(authProblems(withAuth({ session: { expiresInDays: 0 } }))).toEqual([
      "auth.session.expiresInDays: must be an integer from 1 to 90: 0",
    ]);
  });

  it("rejects expiresInDays 91", () => {
    expect(authProblems(withAuth({ session: { expiresInDays: 91 } }))).toEqual([
      "auth.session.expiresInDays: must be an integer from 1 to 90: 91",
    ]);
  });

  it("rejects a fractional expiresInDays", () => {
    expect(authProblems(withAuth({ session: { expiresInDays: 1.5 } }))).toEqual(
      ["auth.session.expiresInDays: must be an integer from 1 to 90: 1.5"],
    );
  });

  it("accepts expiresInDays 1 and 90", () => {
    expect(authProblems(withAuth({ session: { expiresInDays: 1 } }))).toEqual(
      [],
    );
    expect(authProblems(withAuth({ session: { expiresInDays: 90 } }))).toEqual(
      [],
    );
  });

  it("rejects refreshAfterHours 0 against the default 7 days", () => {
    expect(
      authProblems(withAuth({ session: { refreshAfterHours: 0 } })),
    ).toEqual([
      "auth.session.refreshAfterHours: must be an integer from 1 to 168: 0",
    ]);
  });

  it("rejects refreshAfterHours above the session length", () => {
    expect(
      authProblems(
        withAuth({ session: { expiresInDays: 1, refreshAfterHours: 25 } }),
      ),
    ).toEqual([
      "auth.session.refreshAfterHours: must be an integer from 1 to 24: 25",
    ]);
  });

  it("rejects 169 hours against the default 7 days", () => {
    expect(
      authProblems(withAuth({ session: { refreshAfterHours: 169 } })),
    ).toEqual([
      "auth.session.refreshAfterHours: must be an integer from 1 to 168: 169",
    ]);
  });

  it("the refresh limit follows a 2 day session", () => {
    expect(
      authProblems(
        withAuth({ session: { expiresInDays: 2, refreshAfterHours: 48 } }),
      ),
    ).toEqual([]);
    expect(
      authProblems(
        withAuth({ session: { expiresInDays: 2, refreshAfterHours: 49 } }),
      ),
    ).toEqual([
      "auth.session.refreshAfterHours: must be an integer from 1 to 48: 49",
    ]);
  });

  it("accepts refreshAfterHours 168 and 1 with the default session", () => {
    expect(
      authProblems(withAuth({ session: { refreshAfterHours: 168 } })),
    ).toEqual([]);
    expect(
      authProblems(withAuth({ session: { refreshAfterHours: 1 } })),
    ).toEqual([]);
  });

  it("rejects a fractional refreshAfterHours", () => {
    expect(
      authProblems(withAuth({ session: { refreshAfterHours: 2.5 } })),
    ).toEqual([
      "auth.session.refreshAfterHours: must be an integer from 1 to 168: 2.5",
    ]);
  });
});

describe("authProblems: organizationMemberLimit", () => {
  it.each([
    [0, "0"],
    [-1, "-1"],
    [1.5, "1.5"],
    ["50", "50"],
    [1000001, "1000001"],
    [Number.NaN, "NaN"],
    [Number.POSITIVE_INFINITY, "Infinity"],
    [null, "null"],
  ])("rejects %j, shown as %s", (organizationMemberLimit, shown) => {
    expect(authProblems(withAuth({ organizationMemberLimit }))).toEqual([
      `auth.organizationMemberLimit: must be an integer from 1 to 1000000: ${shown}`,
    ]);
  });

  it.each([1, 2, 10000, 1000000])("accepts %i", (organizationMemberLimit) => {
    expect(authProblems({ auth: { organizationMemberLimit } })).toEqual([]);
  });

  it("stops the startup check of the whole config", () => {
    expect(
      gatoConfigProblems(
        [dashboardModule()],
        withAuth({ organizationMemberLimit: 0 }),
      ),
    ).toEqual([
      "auth.organizationMemberLimit: must be an integer from 1 to 1000000: 0",
    ]);
  });

  it("reports the limit next to the other auth problems", () => {
    expect(
      authProblems(
        withAuth({ password: { minLength: 7 }, organizationMemberLimit: 0 }),
      ),
    ).toEqual(
      expect.arrayContaining([
        "auth.password.minLength: must be an integer from 8 to 128: 7",
        "auth.organizationMemberLimit: must be an integer from 1 to 1000000: 0",
      ]),
    );
  });
});

describe("authProblems: emailVerification", () => {
  it('rejects "on"', () => {
    expect(authProblems(withAuth({ emailVerification: "on" }))).toEqual([
      'auth.emailVerification: must be "off" or "required": on',
    ]);
  });

  it('accepts "off" and "required"', () => {
    expect(authProblems(withAuth({ emailVerification: "off" }))).toEqual([]);
    expect(authProblems(withAuth({ emailVerification: "required" }))).toEqual(
      [],
    );
  });
});

describe("authProblems: socialProviders ids", () => {
  it("rejects a duplicate id and points at the first occurrence", () => {
    expect(
      authProblems(withProviders({ id: "google" }, { id: "google" })),
    ).toEqual([
      "auth.socialProviders[1].id: duplicates auth.socialProviders[0]: google",
    ]);
  });

  it("points a third duplicate at the first occurrence", () => {
    expect(
      authProblems(
        withProviders({ id: "github" }, { id: "google" }, { id: "github" }),
      ),
    ).toEqual([
      "auth.socialProviders[2].id: duplicates auth.socialProviders[0]: github",
    ]);
  });

  it("suggests the closest known id for a typo", () => {
    expect(authProblems(withProviders({ id: "gogle" }))).toEqual([
      'auth.socialProviders[0].id: unknown provider: gogle (did you mean "google"?)',
    ]);
  });

  it("gives no suggestion for an id far from every provider", () => {
    expect(authProblems(withProviders({ id: "zzzzzz" }))).toEqual([
      "auth.socialProviders[0].id: unknown provider: zzzzzz",
    ]);
  });

  it("accepts every distinct provider id from better-auth", () => {
    expect(
      authProblems(
        withProviders(
          { id: "apple", label: "Apple" },
          { id: "discord", label: "Discord" },
          { id: "wechat", label: "WeChat" },
        ),
      ),
    ).toEqual([]);
  });
});

describe("authProblems: socialProviders label", () => {
  it("requires a label for an untested provider", () => {
    expect(authProblems(withProviders({ id: "gitlab" }))).toEqual([
      "auth.socialProviders[0].label: required for gitlab",
    ]);
  });

  it("rejects an empty label", () => {
    expect(authProblems(withProviders({ id: "gitlab", label: "" }))).toEqual([
      "auth.socialProviders[0].label: must be 1 to 40 characters",
    ]);
  });

  it("rejects a 41 character label", () => {
    expect(
      authProblems(withProviders({ id: "gitlab", label: "a".repeat(41) })),
    ).toEqual(["auth.socialProviders[0].label: must be 1 to 40 characters"]);
  });

  it("rejects an empty label on a tested provider too", () => {
    expect(authProblems(withProviders({ id: "github", label: "" }))).toEqual([
      "auth.socialProviders[0].label: must be 1 to 40 characters",
    ]);
  });

  it("accepts a 40 character label and a 1 character label", () => {
    expect(
      authProblems(withProviders({ id: "gitlab", label: "a".repeat(40) })),
    ).toEqual([]);
    expect(authProblems(withProviders({ id: "gitlab", label: "a" }))).toEqual(
      [],
    );
  });

  it("does not require a label for google, github or microsoft", () => {
    expect(
      authProblems(
        withProviders({ id: "google" }, { id: "github" }, { id: "microsoft" }),
      ),
    ).toEqual([]);
  });

  it("accepts a custom label on a tested provider", () => {
    expect(
      authProblems(withProviders({ id: "github", label: "Code" })),
    ).toEqual([]);
  });

  it("accepts a label on an untested provider", () => {
    expect(
      authProblems(withProviders({ id: "gitlab", label: "GitLab" })),
    ).toEqual([]);
  });

  it("reports the index of the failing provider", () => {
    expect(
      authProblems(withProviders({ id: "github" }, { id: "gitlab" })),
    ).toEqual(["auth.socialProviders[1].label: required for gitlab"]);
  });
});

describe("authProblems: provider-specific options", () => {
  it("rejects hostedDomain on github", () => {
    expect(
      authProblems(
        withProviders({ id: "github", hostedDomain: "example.com" }),
      ),
    ).toEqual([
      "auth.socialProviders[0].hostedDomain: not an option for github",
    ]);
  });

  it("rejects tenantId on google", () => {
    expect(
      authProblems(withProviders({ id: "google", tenantId: "common" })),
    ).toEqual(["auth.socialProviders[0].tenantId: not an option for google"]);
  });

  it("rejects hostedDomain on microsoft", () => {
    expect(
      authProblems(
        withProviders({ id: "microsoft", hostedDomain: "example.com" }),
      ),
    ).toEqual([
      "auth.socialProviders[0].hostedDomain: not an option for microsoft",
    ]);
  });

  it("rejects tenantId and hostedDomain on an untested provider", () => {
    expect(
      authProblems(
        withProviders({
          id: "gitlab",
          label: "GitLab",
          tenantId: "common",
          hostedDomain: "example.com",
        }),
      ),
    ).toEqual([
      "auth.socialProviders[0].hostedDomain: not an option for gitlab",
      "auth.socialProviders[0].tenantId: not an option for gitlab",
    ]);
  });

  it("accepts hostedDomain on google and tenantId on microsoft", () => {
    expect(
      authProblems(
        withProviders(
          { id: "google", hostedDomain: "example.com" },
          { id: "microsoft", tenantId: "consumers" },
        ),
      ),
    ).toEqual([]);
  });
});

describe("authProblems: secrets in the config", () => {
  it("rejects clientSecret and names the env variable", () => {
    expect(
      authProblems(withProviders({ id: "google", clientSecret: "x" })),
    ).toEqual([
      "auth.socialProviders[0].clientSecret: secrets go in env: AUTH_GOOGLE_CLIENT_SECRET",
    ]);
  });

  it("rejects apiKey under its own key", () => {
    expect(authProblems(withProviders({ id: "google", apiKey: "x" }))).toEqual([
      "auth.socialProviders[0].apiKey: secrets go in env: AUTH_GOOGLE_CLIENT_SECRET",
    ]);
  });

  it("rejects accessToken under its own key", () => {
    expect(
      authProblems(withProviders({ id: "github", accessToken: "x" })),
    ).toEqual([
      "auth.socialProviders[0].accessToken: secrets go in env: AUTH_GITHUB_CLIENT_SECRET",
    ]);
  });

  it("matches the key case-insensitively", () => {
    expect(
      authProblems(withProviders({ id: "google", ClientSECRET: "x" })),
    ).toEqual([
      "auth.socialProviders[0].ClientSECRET: secrets go in env: AUTH_GOOGLE_CLIENT_SECRET",
    ]);
  });

  it("rejects a secret on an untested provider with that provider's env name", () => {
    expect(
      authProblems(
        withProviders({ id: "gitlab", label: "GitLab", clientSecret: "x" }),
      ),
    ).toEqual([
      "auth.socialProviders[0].clientSecret: secrets go in env: AUTH_GITLAB_CLIENT_SECRET",
    ]);
  });
});

describe("authProblems: microsoft tenantId", () => {
  const line = (value: string) =>
    `auth.socialProviders[0].tenantId: must be "common", "organizations", "consumers" or a tenant GUID: ${value}`;

  it("rejects a tenant name", () => {
    expect(
      authProblems(withProviders({ id: "microsoft", tenantId: "contoso" })),
    ).toEqual([line("contoso")]);
  });

  it("accepts a tenant GUID", () => {
    expect(
      authProblems(
        withProviders({
          id: "microsoft",
          tenantId: "9188040d-6c67-4c5b-b112-36a304b66dad",
        }),
      ),
    ).toEqual([]);
  });

  it("accepts common, organizations and consumers", () => {
    expect(
      authProblems(withProviders({ id: "microsoft", tenantId: "common" })),
    ).toEqual([]);
    expect(
      authProblems(
        withProviders({ id: "microsoft", tenantId: "organizations" }),
      ),
    ).toEqual([]);
    expect(
      authProblems(withProviders({ id: "microsoft", tenantId: "consumers" })),
    ).toEqual([]);
  });

  it("rejects a GUID with a wrong group length", () => {
    expect(
      authProblems(
        withProviders({
          id: "microsoft",
          tenantId: "9188040d-6c67-4c5b-b112-36a304b66da",
        }),
      ),
    ).toEqual([line("9188040d-6c67-4c5b-b112-36a304b66da")]);
  });
});

describe("authProblems: prompt and scopes", () => {
  it("rejects an unknown prompt", () => {
    expect(
      authProblems(withProviders({ id: "google", prompt: "none" })),
    ).toEqual([
      'auth.socialProviders[0].prompt: must be "select_account", "consent" or "login": none',
    ]);
  });

  it("accepts every allowed prompt", () => {
    expect(
      authProblems(
        withProviders(
          { id: "google", prompt: "select_account" },
          { id: "microsoft", prompt: "consent" },
        ),
      ),
    ).toEqual([]);
    expect(
      authProblems(withProviders({ id: "google", prompt: "login" })),
    ).toEqual([]);
  });

  it("rejects an empty scope at its index", () => {
    expect(
      authProblems(withProviders({ id: "google", scopes: ["openid", ""] })),
    ).toEqual([
      "auth.socialProviders[0].scopes[1]: must be a non-empty string without spaces",
    ]);
  });

  it("rejects a scope with a space", () => {
    expect(
      authProblems(withProviders({ id: "google", scopes: ["a b"] })),
    ).toEqual([
      "auth.socialProviders[0].scopes[0]: must be a non-empty string without spaces",
    ]);
  });

  it("rejects a non-string scope", () => {
    expect(authProblems(withProviders({ id: "google", scopes: [5] }))).toEqual([
      "auth.socialProviders[0].scopes[0]: must be a non-empty string without spaces",
    ]);
  });

  it("accepts valid scopes", () => {
    expect(
      authProblems(
        withProviders({ id: "google", scopes: ["openid", "email", "profile"] }),
      ),
    ).toEqual([]);
  });
});

describe("authProblems: socialSignInForSuperadmin", () => {
  it("rejects a string", () => {
    expect(
      authProblems(withAuth({ socialSignInForSuperadmin: "yes" })),
    ).toEqual(["auth.socialSignInForSuperadmin: must be true or false"]);
  });

  it("accepts true and false", () => {
    expect(authProblems(withAuth({ socialSignInForSuperadmin: true }))).toEqual(
      [],
    );
    expect(
      authProblems(withAuth({ socialSignInForSuperadmin: false })),
    ).toEqual([]);
  });
});

describe("authProblems: several problems", () => {
  it("lists the password problem before the session problem", () => {
    expect(
      authProblems(
        withAuth({
          password: { minLength: 7 },
          session: { expiresInDays: 0 },
        }),
      ),
    ).toEqual([
      "auth.password.minLength: must be an integer from 8 to 128: 7",
      "auth.session.expiresInDays: must be an integer from 1 to 90: 0",
    ]);
  });
});

describe("gatoConfigProblems and applyGatoConfig: auth", () => {
  it("gatoConfigProblems includes the auth problems", () => {
    expect(
      gatoConfigProblems(
        [dashboardModule()],
        withAuth({ password: { minLength: 7 } }),
      ),
    ).toEqual(["auth.password.minLength: must be an integer from 8 to 128: 7"]);
  });

  it("throws GatoConfigError with the security line, then the auth line", () => {
    const config = {
      auth: { password: { minLength: 7 } },
      security: { csp: { mode: "strict" } },
    } as unknown as GatoConfig;

    expect(() => applyGatoConfig([dashboardModule()], config)).toThrow(
      GatoConfigError,
    );
    expect(
      problemsOf(() => applyGatoConfig([dashboardModule()], config)),
    ).toEqual([
      'security.csp.mode: must be "enforce", "report-only" or "off": strict',
      "auth.password.minLength: must be an integer from 8 to 128: 7",
    ]);
  });

  it("applies a valid auth block without changing the modules", () => {
    expect(
      applyGatoConfig([dashboardModule()], {
        auth: { password: { minLength: 12 } },
      }),
    ).toEqual([dashboardModule()]);
  });
});

describe("socialProviderEnvNames", () => {
  it("maps google to its client id and secret names", () => {
    expect(socialProviderEnvNames("google")).toEqual({
      clientId: "AUTH_GOOGLE_CLIENT_ID",
      clientSecret: "AUTH_GOOGLE_CLIENT_SECRET",
    });
  });

  it("turns a dash into an underscore", () => {
    expect(socialProviderEnvNames("my-provider")).toEqual({
      clientId: "AUTH_MY_PROVIDER_CLIENT_ID",
      clientSecret: "AUTH_MY_PROVIDER_CLIENT_SECRET",
    });
  });

  test.prop([fc.stringMatching(/^[a-z][a-z0-9-]*$/)])(
    "both names are upper case env names without a dash",
    (id) => {
      const { clientId, clientSecret } = socialProviderEnvNames(id);
      expect(clientId).toMatch(/^AUTH_[A-Z0-9_]+_CLIENT_ID$/);
      expect(clientSecret).toMatch(/^AUTH_[A-Z0-9_]+_CLIENT_SECRET$/);
      expect(clientId).not.toContain("-");
      expect(clientSecret).not.toContain("-");
    },
  );
});

describe("defineGatoConfig: auth types", () => {
  it("accepts a valid auth block unchanged", () => {
    const config = {
      auth: {
        password: { minLength: 12 },
        socialProviders: [
          { id: "google", hostedDomain: "example.com" },
          { id: "microsoft", tenantId: "common" },
          { id: "gitlab", label: "GitLab" },
        ],
      },
    } satisfies GatoConfig;
    expect(defineGatoConfig(config)).toBe(config);
  });

  it("rejects a string minLength, an unknown provider and a foreign option at compile time", () => {
    const configs = [
      defineGatoConfig({
        auth: {
          password: {
            // @ts-expect-error minLength is a number
            minLength: "12",
          },
        },
      }),
      defineGatoConfig({
        auth: {
          // @ts-expect-error nope is not a social provider id
          socialProviders: [{ id: "nope" }],
        },
      }),
      defineGatoConfig({
        auth: {
          socialProviders: [
            {
              id: "github",
              // @ts-expect-error hostedDomain is a google option
              hostedDomain: "x",
            },
          ],
        },
      }),
    ] satisfies GatoConfig[];
    const auths: (GatoAuth | undefined)[] = configs.map(
      (config) => config.auth,
    );
    expect(auths).toHaveLength(3);
  });
});

const GUID_SAMPLE = "123e4567-e89b-12d3-a456-426614174000";

function withinOneEdit(left: string, right: string): boolean {
  if (Math.abs(left.length - right.length) > 1) {
    return false;
  }
  const [short, long] =
    left.length <= right.length ? [left, right] : [right, left];
  let index = 0;
  while (index < short.length && short[index] === long[index]) {
    index += 1;
  }
  if (short.length === long.length) {
    return short.slice(index + 1) === long.slice(index + 1);
  }
  return short.slice(index) === long.slice(index + 1);
}

describe("authProblems: mutation gaps", () => {
  it("bounds refresh by the default 7 days when expiresInDays is out of range", () => {
    expect(
      authProblems(
        withAuth({ session: { expiresInDays: 100, refreshAfterHours: 200 } }),
      ),
    ).toEqual([
      "auth.session.expiresInDays: must be an integer from 1 to 90: 100",
      "auth.session.refreshAfterHours: must be an integer from 1 to 168: 200",
    ]);
  });

  it("accepts refresh within the default bound when expiresInDays is out of range", () => {
    expect(
      authProblems(
        withAuth({ session: { expiresInDays: 100, refreshAfterHours: 168 } }),
      ),
    ).toEqual([
      "auth.session.expiresInDays: must be an integer from 1 to 90: 100",
    ]);
  });

  it("accepts a refresh value with no expiresInDays", () => {
    expect(
      authProblems(withAuth({ session: { refreshAfterHours: 24 } })),
    ).toEqual([]);
  });

  it("gives no hint for an id far from every provider", () => {
    expect(authProblems(withProviders({ id: "googlexyz" }))).toEqual([
      "auth.socialProviders[0].id: unknown provider: googlexyz",
    ]);
  });

  it("suggests a provider at edit distance 2", () => {
    expect(authProblems(withProviders({ id: "gthb" }))).toEqual([
      'auth.socialProviders[0].id: unknown provider: gthb (did you mean "github"?)',
    ]);
  });

  it("gives no hint for a non-string id", () => {
    expect(authProblems(withProviders({ id: 5 }))).toEqual([
      "auth.socialProviders[0].id: unknown provider: 5",
    ]);
  });

  it("rejects a non-string label", () => {
    expect(authProblems(withProviders({ id: "google", label: 5 }))).toEqual([
      "auth.socialProviders[0].label: must be 1 to 40 characters",
    ]);
  });

  it("reports only the foreign option for tenantId on github", () => {
    expect(
      authProblems(withProviders({ id: "github", tenantId: "x" })),
    ).toEqual(["auth.socialProviders[0].tenantId: not an option for github"]);
  });

  it("rejects a non-string microsoft tenantId even when it wraps a GUID", () => {
    expect(
      authProblems(withProviders({ id: "microsoft", tenantId: [GUID_SAMPLE] })),
    ).toEqual([
      `auth.socialProviders[0].tenantId: must be "common", "organizations", "consumers" or a tenant GUID: ${GUID_SAMPLE}`,
    ]);
  });

  it("rejects a microsoft tenantId with a character before the GUID", () => {
    expect(
      authProblems(
        withProviders({ id: "microsoft", tenantId: `x${GUID_SAMPLE}` }),
      ),
    ).toEqual([
      `auth.socialProviders[0].tenantId: must be "common", "organizations", "consumers" or a tenant GUID: x${GUID_SAMPLE}`,
    ]);
  });

  it("rejects a microsoft tenantId with a character after the GUID", () => {
    expect(
      authProblems(
        withProviders({ id: "microsoft", tenantId: `${GUID_SAMPLE}x` }),
      ),
    ).toEqual([
      `auth.socialProviders[0].tenantId: must be "common", "organizations", "consumers" or a tenant GUID: ${GUID_SAMPLE}x`,
    ]);
  });

  it("accepts a bare microsoft tenant GUID", () => {
    expect(
      authProblems(withProviders({ id: "microsoft", tenantId: GUID_SAMPLE })),
    ).toEqual([]);
  });

  it("rejects an unknown prompt value on google with only the prompt problem", () => {
    expect(
      authProblems(withProviders({ id: "google", prompt: "bogus" })),
    ).toEqual([
      'auth.socialProviders[0].prompt: must be "select_account", "consent" or "login": bogus',
    ]);
  });

  it("rejects an unknown prompt value on microsoft with only the prompt problem", () => {
    expect(
      authProblems(withProviders({ id: "microsoft", prompt: "bogus" })),
    ).toEqual([
      'auth.socialProviders[0].prompt: must be "select_account", "consent" or "login": bogus',
    ]);
  });

  it("reports only the foreign option for a bogus prompt on github", () => {
    expect(
      authProblems(withProviders({ id: "github", prompt: "bogus" })),
    ).toEqual(["auth.socialProviders[0].prompt: not an option for github"]);
  });

  test.prop([fc.constantFrom(...SOCIAL_PROVIDER_IDS), fc.nat({ max: 20 })], {
    numRuns: 200,
  })(
    "suggests the original id when one character is deleted and no other provider is as close",
    (id, position) => {
      const at = position % id.length;
      const mutated = id.slice(0, at) + id.slice(at + 1);
      const rivals = SOCIAL_PROVIDER_IDS.filter(
        (candidate) => candidate !== id && withinOneEdit(mutated, candidate),
      );
      fc.pre(
        mutated.length >= 3 &&
          id.length >= 4 &&
          !(SOCIAL_PROVIDER_IDS as readonly string[]).includes(mutated) &&
          rivals.length === 0,
      );
      const [problem] = authProblems(withProviders({ id: mutated }));
      expect(problem).toContain(`did you mean "${id}"?`);
    },
  );
});
