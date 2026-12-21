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
  DEFAULT_MAGIC_LINK_MINUTES,
  MAX_MAGIC_LINK_MINUTES,
  MIN_MAGIC_LINK_MINUTES,
  resolveAuthSettings,
} from "../gato-config-auth";

function withAuth(auth: unknown): GatoConfig {
  return { auth } as GatoConfig;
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

const PASSWORD_OFF_REFUSED =
  "auth.password.enabled: false is not supported in this version";

describe("magic link constants", () => {
  it("default to 15 minutes within 5 to 60", () => {
    expect(DEFAULT_MAGIC_LINK_MINUTES).toBe(15);
    expect(MIN_MAGIC_LINK_MINUTES).toBe(5);
    expect(MAX_MAGIC_LINK_MINUTES).toBe(60);
  });
});

describe("authProblems: auth.magicLink switch", () => {
  it("accepts true", () => {
    expect(authProblems(withAuth({ magicLink: true }))).toEqual([]);
  });

  it("accepts false", () => {
    expect(authProblems(withAuth({ magicLink: false }))).toEqual([]);
  });

  it("accepts an empty object", () => {
    expect(authProblems(withAuth({ magicLink: {} }))).toEqual([]);
  });

  it("refuses a string with one problem line", () => {
    expect(authProblems(withAuth({ magicLink: "yes" }))).toEqual([
      "auth.magicLink: must be true, false or an object",
    ]);
  });

  it("refuses null with one problem line", () => {
    expect(authProblems(withAuth({ magicLink: null }))).toEqual([
      "auth.magicLink: must be true, false or an object",
    ]);
  });

  it("refuses an array with one problem line", () => {
    expect(authProblems(withAuth({ magicLink: [] }))).toEqual([
      "auth.magicLink: must be true, false or an object",
    ]);
  });

  it("refuses a number with one problem line", () => {
    expect(authProblems(withAuth({ magicLink: 30 }))).toEqual([
      "auth.magicLink: must be true, false or an object",
    ]);
  });

  it("refuses expiresInMinutes given as a string", () => {
    expect(
      authProblems(withAuth({ magicLink: { expiresInMinutes: "15" } })),
    ).toEqual([
      "auth.magicLink.expiresInMinutes: must be an integer from 5 to 60: 15",
    ]);
  });
});

describe("authProblems: auth.magicLink.expiresInMinutes", () => {
  it.each([5, 15, 60])("accepts %i minutes", (minutes) => {
    expect(
      authProblems(withAuth({ magicLink: { expiresInMinutes: minutes } })),
    ).toEqual([]);
  });

  it("refuses 4 minutes, one below the minimum", () => {
    expect(
      authProblems(withAuth({ magicLink: { expiresInMinutes: 4 } })),
    ).toEqual([
      "auth.magicLink.expiresInMinutes: must be an integer from 5 to 60: 4",
    ]);
  });

  it("refuses 61 minutes, one above the maximum", () => {
    expect(
      authProblems(withAuth({ magicLink: { expiresInMinutes: 61 } })),
    ).toEqual([
      "auth.magicLink.expiresInMinutes: must be an integer from 5 to 60: 61",
    ]);
  });

  it("refuses a fraction inside the range", () => {
    expect(
      authProblems(withAuth({ magicLink: { expiresInMinutes: 7.5 } })),
    ).toEqual([
      "auth.magicLink.expiresInMinutes: must be an integer from 5 to 60: 7.5",
    ]);
  });

  test.prop([fc.integer({ min: 5, max: 60 })])(
    "accepts every integer from 5 to 60",
    (minutes) => {
      expect(
        authProblems(withAuth({ magicLink: { expiresInMinutes: minutes } })),
      ).toEqual([]);
    },
  );

  test.prop([
    fc.oneof(
      fc.integer({ min: -1000, max: 4 }),
      fc.integer({ min: 61, max: 100000 }),
    ),
  ])("refuses every integer outside 5 to 60", (minutes) => {
    expect(
      authProblems(withAuth({ magicLink: { expiresInMinutes: minutes } })),
    ).toEqual([
      `auth.magicLink.expiresInMinutes: must be an integer from 5 to 60: ${minutes}`,
    ]);
  });

  test.prop([
    fc
      .double({ min: 5, max: 60, noNaN: true })
      .filter((value) => !Number.isInteger(value)),
  ])("refuses every fraction between 5 and 60", (minutes) => {
    expect(
      authProblems(withAuth({ magicLink: { expiresInMinutes: minutes } })),
    ).toEqual([
      `auth.magicLink.expiresInMinutes: must be an integer from 5 to 60: ${minutes}`,
    ]);
  });
});

describe("authProblems: auth.password.enabled in this version", () => {
  it("refuses false", () => {
    expect(authProblems(withAuth({ password: { enabled: false } }))).toEqual([
      PASSWORD_OFF_REFUSED,
    ]);
  });

  it("refuses false even when magic link is on", () => {
    expect(
      authProblems(withAuth({ password: { enabled: false }, magicLink: true })),
    ).toEqual([PASSWORD_OFF_REFUSED]);
  });

  it("refuses false even when magic link has its own duration", () => {
    expect(
      authProblems(
        withAuth({
          password: { enabled: false },
          magicLink: { expiresInMinutes: 30 },
        }),
      ),
    ).toEqual([PASSWORD_OFF_REFUSED]);
  });

  it("accepts true", () => {
    expect(authProblems(withAuth({ password: { enabled: true } }))).toEqual([]);
  });

  it("accepts true together with magic link", () => {
    expect(
      authProblems(withAuth({ password: { enabled: true }, magicLink: true })),
    ).toEqual([]);
  });

  it("accepts an empty password block", () => {
    expect(authProblems(withAuth({ password: {} }))).toEqual([]);
  });

  it("refuses a string with one problem line", () => {
    expect(authProblems(withAuth({ password: { enabled: "no" } }))).toEqual([
      "auth.password.enabled: must be true or false",
    ]);
  });
});

describe("resolveAuthSettings: magicLink", () => {
  it("is null when the config has no auth block", () => {
    const settings = resolveAuthSettings({});
    expect(settings.magicLink).toBeNull();
    expect(settings.passwordMinLength).toBe(8);
  });

  it("is null when auth has no magicLink key", () => {
    expect(resolveAuthSettings({ auth: {} }).magicLink).toBeNull();
  });

  it("is null when magicLink is false", () => {
    expect(
      resolveAuthSettings({ auth: { magicLink: false } }).magicLink,
    ).toBeNull();
  });

  it("is 15 minutes when magicLink is true", () => {
    expect(
      resolveAuthSettings({ auth: { magicLink: true } }).magicLink,
    ).toEqual({ expiresInMinutes: 15 });
  });

  it("is 15 minutes when magicLink is an empty object", () => {
    expect(resolveAuthSettings({ auth: { magicLink: {} } }).magicLink).toEqual({
      expiresInMinutes: 15,
    });
  });

  it("keeps an explicit duration of 30 minutes", () => {
    expect(
      resolveAuthSettings({ auth: { magicLink: { expiresInMinutes: 30 } } })
        .magicLink,
    ).toEqual({ expiresInMinutes: 30 });
  });

  it("keeps an explicit duration of 5 minutes", () => {
    expect(
      resolveAuthSettings({ auth: { magicLink: { expiresInMinutes: 5 } } })
        .magicLink,
    ).toEqual({ expiresInMinutes: 5 });
  });

  it("leaves the other settings at their defaults when magic link is on", () => {
    expect(resolveAuthSettings({ auth: { magicLink: true } })).toEqual({
      passwordMinLength: 8,
      sessionExpiresInSeconds: 604800,
      sessionUpdateAgeSeconds: 86400,
      emailVerification: "off",
      socialProviders: [],
      socialSignInForSuperadmin: false,
      magicLink: { expiresInMinutes: 15 },
    });
  });
});

describe("gatoConfigProblems and applyGatoConfig: magic link", () => {
  it("gatoConfigProblems carries the expiresInMinutes line", () => {
    expect(
      gatoConfigProblems(
        [dashboardModule()],
        withAuth({ magicLink: { expiresInMinutes: 4 } }),
      ),
    ).toContain(
      "auth.magicLink.expiresInMinutes: must be an integer from 5 to 60: 4",
    );
  });

  it("gatoConfigProblems carries the password.enabled line with magic link on", () => {
    expect(
      gatoConfigProblems(
        [dashboardModule()],
        withAuth({ magicLink: true, password: { enabled: false } }),
      ),
    ).toContain(PASSWORD_OFF_REFUSED);
  });

  it("applyGatoConfig throws GatoConfigError for an out-of-range duration", () => {
    const config = withAuth({ magicLink: { expiresInMinutes: 4 } });

    expect(() => applyGatoConfig([dashboardModule()], config)).toThrow(
      GatoConfigError,
    );
    expect(
      problemsOf(() => applyGatoConfig([dashboardModule()], config)),
    ).toEqual([
      "auth.magicLink.expiresInMinutes: must be an integer from 5 to 60: 4",
    ]);
  });

  it("applyGatoConfig throws GatoConfigError for passwords turned off", () => {
    const config = withAuth({ magicLink: true, password: { enabled: false } });

    expect(() => applyGatoConfig([dashboardModule()], config)).toThrow(
      GatoConfigError,
    );
    expect(
      problemsOf(() => applyGatoConfig([dashboardModule()], config)),
    ).toEqual([PASSWORD_OFF_REFUSED]);
  });

  it("applyGatoConfig accepts magic link with passwords left on", () => {
    expect(
      applyGatoConfig([dashboardModule()], {
        auth: {
          magicLink: { expiresInMinutes: 30 },
          password: { enabled: true },
        },
      }),
    ).toEqual([dashboardModule()]);
  });
});

describe("defineGatoConfig: magic link types", () => {
  it("accepts the magic link and password switch keys", () => {
    const config = {
      auth: {
        magicLink: { expiresInMinutes: 30 },
        password: { minLength: 12, enabled: true },
      },
    } satisfies GatoConfig;
    expect(defineGatoConfig(config)).toBe(config);
  });

  it("rejects a string magicLink and a string password switch at compile time", () => {
    const configs = [
      defineGatoConfig({
        auth: {
          // @ts-expect-error magicLink is a boolean or an object
          magicLink: "yes",
        },
      }),
      defineGatoConfig({
        auth: {
          password: {
            // @ts-expect-error enabled is a boolean
            enabled: "no",
          },
        },
      }),
    ] satisfies GatoConfig[];
    expect(configs).toHaveLength(2);
  });
});
