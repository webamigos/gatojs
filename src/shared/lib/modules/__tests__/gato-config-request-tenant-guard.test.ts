import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  applyGatoConfig,
  defineGatoConfig,
  GatoConfigError,
  type GatoConfig,
} from "../gato-config";
import {
  REQUEST_TENANT_GUARD_MODES,
  requestTenantGuardOf,
  securityProblems,
} from "../gato-config-security";

function forcedMode(mode: string | null): GatoConfig {
  return { security: { requestTenantGuard: mode } } as unknown as GatoConfig;
}

describe("REQUEST_TENANT_GUARD_MODES", () => {
  it("lists warn and error", () => {
    expect(REQUEST_TENANT_GUARD_MODES).toEqual(["warn", "error"]);
  });
});

describe("requestTenantGuardOf", () => {
  it.each<[string, GatoConfig]>([
    ["an empty config", {}],
    ["an empty security block", { security: {} }],
    ["other security settings", { security: { csp: { mode: "off" } } }],
    ["an undefined key", { security: { requestTenantGuard: undefined } }],
  ])("is warn for %s", (_label, config) => {
    expect(requestTenantGuardOf(config)).toBe("warn");
  });

  it("is the configured mode", () => {
    expect(
      requestTenantGuardOf({ security: { requestTenantGuard: "warn" } }),
    ).toBe("warn");
    expect(
      requestTenantGuardOf({ security: { requestTenantGuard: "error" } }),
    ).toBe("error");
  });

  it.each(["strict", "", "off", "Warn", " warn", "warn "])(
    "is error for the wrong value %j",
    (mode) => {
      expect(requestTenantGuardOf(forcedMode(mode))).toBe("error");
    },
  );

  it("is error for null", () => {
    expect(requestTenantGuardOf(forcedMode(null))).toBe("error");
  });

  test.prop([fc.string().filter((mode) => mode !== "warn")])(
    "is never warn for another string",
    (mode) => {
      expect(requestTenantGuardOf(forcedMode(mode))).toBe("error");
    },
  );
});

describe("securityProblems: requestTenantGuard", () => {
  it("reports a wrong value", () => {
    expect(securityProblems(forcedMode("strict"))).toEqual([
      'security.requestTenantGuard: must be "warn" or "error": strict',
    ]);
  });

  it("reports null", () => {
    expect(securityProblems(forcedMode(null))).toEqual([
      'security.requestTenantGuard: must be "warn" or "error": null',
    ]);
  });

  it.each<[string, GatoConfig]>([
    ["warn", { security: { requestTenantGuard: "warn" } }],
    ["error", { security: { requestTenantGuard: "error" } }],
    ["a missing key", { security: {} }],
    ["a missing block", {}],
  ])("has no problem for %s", (_label, config) => {
    expect(securityProblems(config)).toEqual([]);
  });

  it("is reported together with the other security problems", () => {
    const problems = securityProblems({
      security: {
        headers: { "Set-Cookie": "a" },
        outbound: { allowedHosts: ["*"] },
        requestTenantGuard: "strict",
      },
    } as unknown as GatoConfig);

    expect(problems).toHaveLength(3);
    expect(problems).toEqual(
      expect.arrayContaining([
        "security.headers.Set-Cookie: not allowed",
        "security.outbound.allowedHosts[0]: use a host name such as example.com or *.example.com",
        'security.requestTenantGuard: must be "warn" or "error": strict',
      ]),
    );
  });

  it("a wrong value stops the app with GatoConfigError", () => {
    expect(() => applyGatoConfig([], forcedMode("strict"))).toThrow(
      GatoConfigError,
    );
    expect(() => applyGatoConfig([], forcedMode("strict"))).toThrow(
      'security.requestTenantGuard: must be "warn" or "error": strict',
    );
  });

  it("rejects a wrong value at compile time", () => {
    const config = defineGatoConfig({
      security: {
        // @ts-expect-error strict is not a RequestTenantGuardMode
        requestTenantGuard: "strict",
      },
    });

    expect(config).toEqual({ security: { requestTenantGuard: "strict" } });
  });
});
