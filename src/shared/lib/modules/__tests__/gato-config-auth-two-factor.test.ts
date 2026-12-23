import { describe, expect, it } from "vitest";
import {
  applyGatoConfig,
  defineGatoConfig,
  GatoConfigError,
  gatoConfigProblems,
  type GatoConfig,
} from "../gato-config";
import { authProblems, resolveAuthSettings } from "../gato-config-auth";

const NOT_A_BOOLEAN = "auth.twoFactor: must be true or false";
const NEEDS_PASSWORDS =
  "auth.twoFactor: needs password sign-in; remove auth.password.enabled: false or auth.twoFactor";
const PASSWORD_OFF_NEEDS_MAGIC_LINK =
  "auth.password.enabled: false needs auth.magicLink";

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

describe("resolveAuthSettings: twoFactorEnabled", () => {
  it("is false when the config has no auth block", () => {
    expect(resolveAuthSettings({}).twoFactorEnabled).toBe(false);
  });

  it("is false when auth has no twoFactor key", () => {
    expect(resolveAuthSettings({ auth: {} }).twoFactorEnabled).toBe(false);
  });

  it("is false when twoFactor is false", () => {
    expect(
      resolveAuthSettings({ auth: { twoFactor: false } }).twoFactorEnabled,
    ).toBe(false);
  });

  it("is true when twoFactor is true and leaves the other settings at their defaults", () => {
    expect(resolveAuthSettings({ auth: { twoFactor: true } })).toEqual({
      passwordMinLength: 8,
      passwordEnabled: true,
      sessionExpiresInSeconds: 604800,
      sessionUpdateAgeSeconds: 86400,
      emailVerification: "off",
      socialProviders: [],
      socialSignInForSuperadmin: false,
      magicLink: null,
      organizationMemberLimit: 10000,
      twoFactorEnabled: true,
    });
  });
});

describe("authProblems: auth.twoFactor", () => {
  it.each([
    ["true", { twoFactor: true }],
    ["false", { twoFactor: false }],
    ["an undefined value", { twoFactor: undefined }],
    [
      "true with passwords explicitly on",
      { twoFactor: true, password: { enabled: true } },
    ],
    [
      "true with only a password length",
      { twoFactor: true, password: { minLength: 12 } },
    ],
    [
      "true with magic link next to passwords",
      { twoFactor: true, magicLink: true },
    ],
    [
      "false with passwords off",
      { twoFactor: false, password: { enabled: false }, magicLink: true },
    ],
    [
      "no twoFactor key with passwords off",
      { password: { enabled: false }, magicLink: true },
    ],
  ])("accepts %s", (_case, auth) => {
    expect(authProblems(withAuth(auth))).toEqual([]);
  });

  it.each([
    ["a string", "yes"],
    ["the string false", "false"],
    ["null", null],
    ["a number", 1],
    ["zero", 0],
    ["an object", {}],
    ["an array", [true]],
  ])("refuses %s with one problem line", (_case, twoFactor) => {
    expect(authProblems(withAuth({ twoFactor }))).toEqual([NOT_A_BOOLEAN]);
  });

  it("refuses true when passwords are off", () => {
    expect(
      authProblems(
        withAuth({
          twoFactor: true,
          password: { enabled: false },
          magicLink: true,
        }),
      ),
    ).toEqual([NEEDS_PASSWORDS]);
  });

  it("lists its problem after the password switch problem", () => {
    expect(
      authProblems(withAuth({ twoFactor: true, password: { enabled: false } })),
    ).toEqual([PASSWORD_OFF_NEEDS_MAGIC_LINK, NEEDS_PASSWORDS]);
  });
});

describe("gatoConfigProblems and applyGatoConfig: auth.twoFactor", () => {
  it("gatoConfigProblems carries the line about a wrong type", () => {
    expect(gatoConfigProblems([], withAuth({ twoFactor: "yes" }))).toEqual([
      NOT_A_BOOLEAN,
    ]);
  });

  it("applyGatoConfig stops the start with passwords off", () => {
    const config = withAuth({
      twoFactor: true,
      password: { enabled: false },
      magicLink: true,
    });

    expect(problemsOf(() => applyGatoConfig([], config))).toEqual([
      NEEDS_PASSWORDS,
    ]);
  });

  it("applyGatoConfig accepts true with passwords on", () => {
    expect(applyGatoConfig([], withAuth({ twoFactor: true }))).toEqual([]);
  });
});

describe("defineGatoConfig: auth.twoFactor type", () => {
  it("accepts a boolean", () => {
    const config = { auth: { twoFactor: true } } satisfies GatoConfig;

    expect(defineGatoConfig(config)).toBe(config);
  });

  it("rejects a string at compile time", () => {
    const config = defineGatoConfig({
      auth: {
        // @ts-expect-error twoFactor is a boolean
        twoFactor: "yes",
      },
    });

    expect(problemsOf(() => applyGatoConfig([], config))).toEqual([
      NOT_A_BOOLEAN,
    ]);
  });
});
