import type { EnvSource } from "@gatojs/env";
import { describe, expect, it, vi } from "vitest";
import {
  verifyAuthAtBuild,
  type AuthStartupCheckInput,
} from "@/shared/lib/auth/auth-startup-checks";
import type { AuthSettings } from "@/shared/lib/modules/gato-config-auth";

const MAIL_NEVER_ARRIVES =
  'auth.emailVerification is "required" but MAIL_PROVIDER is console: verification mail would never arrive';
const NOBODY_COULD_SIGN_IN =
  "auth.password.enabled is false but MAIL_PROVIDER is console: nobody could sign in";
const OPEN_SIGNUP_GAP =
  'AUTH_PUBLIC_SIGNUP=true with MULTI_ORG=true and auth.emailVerification "off": anyone can sign up with another person\'s address; set auth.emailVerification to "required"';
const NOBODY_CAN_REGISTER =
  "auth.password.enabled is false but a module declares a required sign-up field: new users cannot register themselves and organization invitations do not work for people without an account, only a global admin can add them";
const TWO_FACTOR_PLUGIN_TWICE =
  'auth.twoFactor is on, but authPlugins already contains a "two-factor" plugin. Remove that plugin or turn the setting off.';

const DEFAULTS: AuthSettings = {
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
};
const VERIFICATION_REQUIRED: AuthSettings = {
  ...DEFAULTS,
  emailVerification: "required",
};

function outputOf(
  source: EnvSource,
  settings: AuthSettings,
  input: Partial<AuthStartupCheckInput> = {},
) {
  const io = { warn: vi.fn(), error: vi.fn(), exit: vi.fn() };
  verifyAuthAtBuild({
    source,
    io,
    moduleSchemas: [],
    options: {},
    settings,
    requiredSignupField: false,
    ...input,
  });
  return {
    warnings: io.warn.mock.calls,
    errors: io.error.mock.calls,
    exits: io.exit.mock.calls,
  };
}

const NOTHING = { warnings: [], errors: [], exits: [] };

describe("verifyAuthAtBuild with an incomplete environment", () => {
  it("fails for required verification with an explicit console provider", () => {
    expect(
      outputOf(
        { TARGET_ENV: "production", MAIL_PROVIDER: "console" },
        VERIFICATION_REQUIRED,
      ),
    ).toEqual({ warnings: [], errors: [[MAIL_NEVER_ARRIVES]], exits: [[1]] });
  });

  it("prints every error but exits once", () => {
    expect(
      outputOf(
        { TARGET_ENV: "production", MAIL_PROVIDER: "console" },
        { ...VERIFICATION_REQUIRED, passwordEnabled: false },
      ),
    ).toEqual({
      warnings: [],
      errors: [[MAIL_NEVER_ARRIVES], [NOBODY_COULD_SIGN_IN]],
      exits: [[1]],
    });
  });

  it.each<[string, EnvSource]>([
    ["no MAIL_PROVIDER", {}],
    ["a blank MAIL_PROVIDER", { MAIL_PROVIDER: "  " }],
    ["smtp without a host", { MAIL_PROVIDER: "smtp" }],
    ["a module transport", { MAIL_PROVIDER: "ses" }],
  ])("says nothing about mail with %s", (_, mail) => {
    expect(
      outputOf(
        { TARGET_ENV: "production", ...mail },
        {
          ...VERIFICATION_REQUIRED,
          passwordEnabled: false,
          magicLink: { expiresInMinutes: 15 },
        },
      ),
    ).toEqual(NOTHING);
  });

  it("fails for a second two-factor plugin even with an empty environment", () => {
    expect(
      outputOf(
        {},
        { ...DEFAULTS, twoFactorEnabled: true },
        { authPluginIds: ["two-factor"] },
      ),
    ).toEqual({
      warnings: [],
      errors: [[TWO_FACTOR_PLUGIN_TWICE]],
      exits: [[1]],
    });
  });

  it("warns about open sign-up without verification and does not exit", () => {
    expect(
      outputOf(
        {
          TARGET_ENV: "staging",
          AUTH_PUBLIC_SIGNUP: "true",
          MULTI_ORG: "true",
        },
        DEFAULTS,
      ),
    ).toEqual({ warnings: [[OPEN_SIGNUP_GAP]], errors: [], exits: [] });
  });

  it.each<[string, EnvSource]>([
    ["AUTH_PUBLIC_SIGNUP", { MULTI_ORG: "true" }],
    ["MULTI_ORG", { AUTH_PUBLIC_SIGNUP: "true" }],
  ])("does not warn about open sign-up without %s", (_, flags) => {
    expect(outputOf({ TARGET_ENV: "staging", ...flags }, DEFAULTS)).toEqual(
      NOTHING,
    );
  });

  it("warns about a required sign-up field with passwords off", () => {
    expect(
      outputOf(
        { TARGET_ENV: "production" },
        { ...DEFAULTS, passwordEnabled: false },
        { requiredSignupField: true },
      ),
    ).toEqual({ warnings: [[NOBODY_CAN_REGISTER]], errors: [], exits: [] });
  });

  it.each<[string, EnvSource]>([
    ["MULTI_ORG", { TARGET_ENV: "production", MULTI_ORG: "maybe" }],
    ["TARGET_ENV", { TARGET_ENV: "prod" }],
  ])("prints nothing when %s cannot be parsed", (_, source) => {
    expect(
      outputOf(
        { MAIL_PROVIDER: "console", ...source },
        { ...VERIFICATION_REQUIRED, twoFactorEnabled: true },
        { authPluginIds: ["two-factor"] },
      ),
    ).toEqual(NOTHING);
  });
});
