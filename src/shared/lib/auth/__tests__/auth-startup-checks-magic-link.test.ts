import { describe, expect, it } from "vitest";
import { authStartupFindings } from "@/shared/lib/auth/auth-startup-checks";
import type { AuthSettings } from "@/shared/lib/modules/gato-config-auth";

const LINKS_NEVER_ARRIVE =
  "auth.magicLink is on but MAIL_PROVIDER is console: sign-in links would never arrive";

const MAGIC_LINK_ON: AuthSettings = {
  passwordMinLength: 8,
  passwordEnabled: true,
  sessionExpiresInSeconds: 604800,
  sessionUpdateAgeSeconds: 86400,
  organizationMemberLimit: 10000,
  emailVerification: "off",
  socialProviders: [],
  socialSignInForSuperadmin: false,
  magicLink: { expiresInMinutes: 15 },
  twoFactorEnabled: false,
};

const MAGIC_LINK_OFF: AuthSettings = { ...MAGIC_LINK_ON, magicLink: null };

describe("magic link without a real mail provider", () => {
  it("is a warning in production, not an error", () => {
    expect(
      authStartupFindings({
        settings: MAGIC_LINK_ON,
        targetEnv: "production",
        mailProvider: "console",
        publicSignup: false,
        multiOrg: false,
        requiredSignupField: false,
      }),
    ).toEqual({ errors: [], warnings: [LINKS_NEVER_ARRIVE] });
  });

  it("is a warning in staging", () => {
    expect(
      authStartupFindings({
        settings: MAGIC_LINK_ON,
        targetEnv: "staging",
        mailProvider: "console",
        publicSignup: false,
        multiOrg: false,
        requiredSignupField: false,
      }),
    ).toEqual({ errors: [], warnings: [LINKS_NEVER_ARRIVE] });
  });

  it("is nothing locally (the development target)", () => {
    expect(
      authStartupFindings({
        settings: MAGIC_LINK_ON,
        targetEnv: "local",
        mailProvider: "console",
        publicSignup: false,
        multiOrg: false,
        requiredSignupField: false,
      }),
    ).toEqual({ errors: [], warnings: [] });
  });

  it("is nothing in production with SMTP", () => {
    expect(
      authStartupFindings({
        settings: MAGIC_LINK_ON,
        targetEnv: "production",
        mailProvider: "smtp",
        publicSignup: false,
        multiOrg: false,
        requiredSignupField: false,
      }),
    ).toEqual({ errors: [], warnings: [] });
  });

  it("is nothing in production with console mail when magic link is off", () => {
    expect(
      authStartupFindings({
        settings: MAGIC_LINK_OFF,
        targetEnv: "production",
        mailProvider: "console",
        publicSignup: false,
        multiOrg: false,
        requiredSignupField: false,
      }),
    ).toEqual({ errors: [], warnings: [] });
  });
});
