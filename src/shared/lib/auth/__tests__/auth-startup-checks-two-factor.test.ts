import { describe, expect, it } from "vitest";
import { authStartupFindings } from "@/shared/lib/auth/auth-startup-checks";
import type { AuthSettings } from "@/shared/lib/modules/gato-config-auth";

const TWO_PLUGINS =
  'auth.twoFactor is on, but authPlugins already contains a "two-factor" plugin. Remove that plugin or turn the setting off.';

const TWO_FACTOR_ON: AuthSettings = {
  passwordMinLength: 8,
  passwordEnabled: true,
  sessionExpiresInSeconds: 604800,
  sessionUpdateAgeSeconds: 86400,
  organizationMemberLimit: 10000,
  emailVerification: "off",
  socialProviders: [],
  socialSignInForSuperadmin: false,
  magicLink: null,
  twoFactorEnabled: true,
};

function findings(authPluginIds?: string[]) {
  return authStartupFindings({
    settings: TWO_FACTOR_ON,
    targetEnv: "local",
    mailProvider: "smtp",
    publicSignup: false,
    multiOrg: false,
    requiredSignupField: false,
    authPluginIds,
  });
}

describe("auth.twoFactor and the project's own auth plugins", () => {
  it.each([
    ["no list of plugins", undefined],
    ["an empty list", []],
    ["plugins with similar ids", ["two-factor-log", "my-two-factor"]],
  ])("%s is fine", (_case, authPluginIds) => {
    expect(findings(authPluginIds)).toEqual({ errors: [], warnings: [] });
  });

  it("a second two-factor plugin is an error outside production too", () => {
    expect(findings(["passkey", "two-factor"])).toEqual({
      errors: [TWO_PLUGINS],
      warnings: [],
    });
  });
});
