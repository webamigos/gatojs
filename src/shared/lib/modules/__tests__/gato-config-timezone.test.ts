import { describe, expect, it } from "vitest";
import type { ModuleDef } from "../define-module";
import {
  applyGatoConfig,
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

function reservedAppModule(): ModuleDef {
  return { key: "app", nav: [], routePrefixes: [] };
}

function configWithTimezone(timezone: string): GatoConfig {
  return { timezone };
}

describe("gatoConfigProblems: timezone", () => {
  it("a config without a timezone has no problems", () => {
    expect(gatoConfigProblems([dashboardModule()], {})).toEqual([]);
  });

  it.each(["Europe/Warsaw", "UTC", "America/New_York"])(
    "the IANA zone %s has no problems",
    (timezone) => {
      expect(
        gatoConfigProblems([dashboardModule()], configWithTimezone(timezone)),
      ).toEqual([]);
    },
  );

  it.each(["CET+1", "europe/warsaw", "Mars/Base", "utc", ""])(
    "the non-IANA zone %j is reported with its value",
    (timezone) => {
      expect(
        gatoConfigProblems([dashboardModule()], configWithTimezone(timezone)),
      ).toEqual([`timezone: not an IANA time zone: ${timezone}`]);
    },
  );

  it("lists reserved-key and module problems before the timezone problem and branding problems after it", () => {
    expect(
      gatoConfigProblems([reservedAppModule(), dashboardModule()], {
        timezone: "CET+1",
        branding: {
          logo: { src: "logo.svg", alt: "Acme", width: 120, height: 32 },
        },
        modules: { billing: {} },
      }),
    ).toEqual([
      "modules.app: the key app is reserved for core-hosted slots and cannot be a module key",
      "modules.billing: unknown module: billing",
      "timezone: not an IANA time zone: CET+1",
      'branding.logo.src: must start with a single "/" (a file in public/): logo.svg',
    ]);
  });
});

describe("applyGatoConfig: timezone", () => {
  it("throws GatoConfigError naming the bad zone", () => {
    expect(() =>
      applyGatoConfig([dashboardModule()], configWithTimezone("CET+1")),
    ).toThrow(GatoConfigError);
  });

  it("the error message contains the timezone line", () => {
    let caught: unknown;
    try {
      applyGatoConfig([dashboardModule()], configWithTimezone("CET+1"));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(GatoConfigError);
    expect((caught as GatoConfigError).message).toContain(
      "- timezone: not an IANA time zone: CET+1",
    );
    expect((caught as GatoConfigError).problems).toEqual([
      "timezone: not an IANA time zone: CET+1",
    ]);
  });

  it.each(["Europe/Warsaw", "UTC"])(
    "accepts the zone %s and returns the modules",
    (timezone) => {
      expect(
        applyGatoConfig([dashboardModule()], configWithTimezone(timezone)).map(
          (moduleDef) => moduleDef.key,
        ),
      ).toEqual(["dashboard"]);
    },
  );
});
