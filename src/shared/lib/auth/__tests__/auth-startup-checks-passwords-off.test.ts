import { describe, expect, it } from "vitest";
import {
  authStartupFindings,
  type AuthStartupInput,
} from "@/shared/lib/auth/auth-startup-checks";
import type { AuthSettings } from "@/shared/lib/modules/gato-config-auth";

const NOBODY_COULD_SIGN_IN =
  "auth.password.enabled is false but MAIL_PROVIDER is console: nobody could sign in";

const PASSWORDS_OFF: AuthSettings = {
  passwordMinLength: 8,
  passwordEnabled: false,
  sessionExpiresInSeconds: 604800,
  sessionUpdateAgeSeconds: 86400,
  emailVerification: "off",
  socialProviders: [],
  socialSignInForSuperadmin: false,
  magicLink: { expiresInMinutes: 15 },
};

function findingsFor(input: Partial<AuthStartupInput>) {
  return authStartupFindings({
    settings: PASSWORDS_OFF,
    targetEnv: "production",
    mailProvider: "console",
    publicSignup: false,
    multiOrg: false,
    ...input,
  });
}

describe("passwords off without a real mail provider", () => {
  it("is an error in production", () => {
    const findings = findingsFor({ targetEnv: "production" });

    expect(findings.errors).toEqual([NOBODY_COULD_SIGN_IN]);
    expect(findings.warnings).not.toContain(NOBODY_COULD_SIGN_IN);
  });

  it("is a warning in staging, not an error", () => {
    const findings = findingsFor({ targetEnv: "staging" });

    expect(findings.errors).toEqual([]);
    expect(findings.warnings).toContain(NOBODY_COULD_SIGN_IN);
  });

  it("is nothing locally", () => {
    expect(findingsFor({ targetEnv: "local" })).toEqual({
      errors: [],
      warnings: [],
    });
  });

  it.each(["production", "staging"] as const)(
    "is nothing in %s with SMTP",
    (targetEnv) => {
      expect(findingsFor({ targetEnv, mailProvider: "smtp" })).toEqual({
        errors: [],
        warnings: [],
      });
    },
  );

  it("is no error in production when passwords are on", () => {
    expect(
      findingsFor({ settings: { ...PASSWORDS_OFF, passwordEnabled: true } })
        .errors,
    ).toEqual([]);
  });
});
