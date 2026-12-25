import { describe, expect, it } from "vitest";
import type { ModuleDef } from "../define-module";
import {
  applyGatoConfig,
  defineGatoConfig,
  GatoConfigError,
  gatoConfigProblems,
  type GatoConfig,
} from "../gato-config";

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

function accountModule(): ModuleDef {
  return {
    key: "account",
    nav: [
      {
        id: "account.home",
        href: "/account",
        labelKey: "nav",
        icon: "user-cog",
        order: 90,
      },
    ],
    routePrefixes: ["/account"],
  };
}

function modules(): ModuleDef[] {
  return [dashboardModule(), accountModule()];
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

describe("applyGatoConfig: app and security problems", () => {
  it("throws GatoConfigError with the app problem before the security problem", () => {
    const config = {
      app: { name: "" },
      security: { csp: { mode: "strict" } },
    } as unknown as GatoConfig;

    expect(() => applyGatoConfig(modules(), config)).toThrow(GatoConfigError);
    expect(problemsOf(() => applyGatoConfig(modules(), config))).toEqual([
      "app.name: must not be blank",
      'security.csp.mode: must be "enforce", "report-only" or "off": strict',
    ]);
  });

  it("throws on a disabled dashboard without homePath", () => {
    expect(
      problemsOf(() =>
        applyGatoConfig(modules(), {
          modules: { dashboard: { enabled: false } },
        }),
      ),
    ).toEqual([
      "app.homePath: modules.dashboard is disabled; set app.homePath to a page of an enabled module",
    ]);
  });

  it("accepts a disabled dashboard with homePath set to an enabled page", () => {
    expect(
      applyGatoConfig(modules(), {
        modules: { dashboard: { enabled: false } },
        app: { homePath: "/account" },
      }).map((moduleDef) => moduleDef.key),
    ).toEqual(["account"]);
  });

  it("returns the modules unchanged for valid app and security blocks", () => {
    expect(
      applyGatoConfig(modules(), {
        app: { name: "Acme", homePath: "/dashboard" },
        security: { headers: { "X-Frame-Options": "SAMEORIGIN" } },
      }),
    ).toEqual(modules());
  });
});

describe("gatoConfigProblems: app and security come last", () => {
  it("appends the app and security problems after the timezone and logging problems", () => {
    const config = {
      timezone: "Mars/Base",
      logging: { redactKeys: [""] },
      app: { titleTemplate: "Acme" },
      security: { headers: { "Set-Cookie": "a" } },
    } as GatoConfig;

    expect(gatoConfigProblems(modules(), config)).toEqual([
      "timezone: not an IANA time zone: Mars/Base",
      "logging.redactKeys[0]: must not be blank",
      'app.titleTemplate: must contain "%s" exactly once',
      "security.headers.Set-Cookie: not allowed",
    ]);
  });

  it("reports the home path of a disabled module", () => {
    expect(
      gatoConfigProblems(modules(), {
        modules: { account: { enabled: false } },
        app: { homePath: "/account" },
      } as GatoConfig),
    ).toEqual(["app.homePath: no enabled module has a page at /account"]);
  });
});

describe("defineGatoConfig: app and security types", () => {
  it("returns a config with app and security unchanged", () => {
    const config = {
      app: {
        name: "Acme",
        description: { pl: "Aplikacja Acme", en: "The Acme app" },
        titleTemplate: "%s · Acme",
        icons: { icon: { src: "/icon.png", width: 32, height: 32 } },
        openGraph: {
          image: { src: "/og.png", width: 1200, height: 630, alt: "Acme" },
        },
        homePath: "/dashboard",
      },
      security: {
        headers: { "X-Frame-Options": "SAMEORIGIN" },
        csp: {
          mode: "enforce" as const,
          directives: { "img-src": ["https://images.example.com"] },
          reportUri: "/csp-report",
        },
      },
    };

    expect(defineGatoConfig(config)).toBe(config);
  });

  it("rejects a wrong homePath type, csp mode and directive name at compile time", () => {
    const configs = [
      defineGatoConfig({
        app: {
          // @ts-expect-error homePath is a string
          homePath: 1,
        },
      }),
      defineGatoConfig({
        security: {
          csp: {
            // @ts-expect-error strict is not a CspMode
            mode: "strict",
          },
        },
      }),
      defineGatoConfig({
        security: {
          csp: {
            directives: {
              // @ts-expect-error scripts-src is not a CSP directive
              "scripts-src": ["'self'"],
            },
          },
        },
      }),
      defineGatoConfig({
        app: {
          description: {
            // @ts-expect-error not-a-locale is not a MessageLocale
            "not-a-locale": "x",
          },
        },
      }),
    ];

    expect(configs).toHaveLength(4);
  });
});
