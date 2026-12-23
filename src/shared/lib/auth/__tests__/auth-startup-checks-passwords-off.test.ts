import { describe, expect, it, vi } from "vitest";
import {
  authStartupFindings,
  verifyAuthOnStartup,
  type AuthStartupInput,
} from "@/shared/lib/auth/auth-startup-checks";
import type { AuthSettings } from "@/shared/lib/modules/gato-config-auth";

const NOBODY_COULD_SIGN_IN =
  "auth.password.enabled is false but MAIL_PROVIDER is console: nobody could sign in";

const NOBODY_CAN_REGISTER =
  "auth.password.enabled is false but a module declares a required sign-up field: new users cannot register themselves and organization invitations do not work for people without an account, only a global admin can add them";

const PASSWORDS_OFF: AuthSettings = {
  passwordMinLength: 8,
  passwordEnabled: false,
  sessionExpiresInSeconds: 604800,
  sessionUpdateAgeSeconds: 86400,
  organizationMemberLimit: 10000,
  emailVerification: "off",
  socialProviders: [],
  socialSignInForSuperadmin: false,
  magicLink: { expiresInMinutes: 15 },
  twoFactorEnabled: false,
};

function findingsFor(input: Partial<AuthStartupInput>) {
  return authStartupFindings({
    settings: PASSWORDS_OFF,
    targetEnv: "production",
    mailProvider: "console",
    publicSignup: false,
    multiOrg: false,
    requiredSignupField: false,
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

describe("passwords off with a required sign-up field", () => {
  it.each([
    ["production", false],
    ["production", true],
    ["staging", false],
    ["staging", true],
  ] as const)(
    "is only a warning in %s with public sign-up %s",
    (targetEnv, publicSignup) => {
      expect(
        findingsFor({
          targetEnv,
          publicSignup,
          mailProvider: "smtp",
          requiredSignupField: true,
        }),
      ).toEqual({ errors: [], warnings: [NOBODY_CAN_REGISTER] });
    },
  );

  it("stays a warning in production next to the console mail error", () => {
    const findings = findingsFor({
      targetEnv: "production",
      mailProvider: "console",
      requiredSignupField: true,
    });

    expect(findings.errors).toEqual([NOBODY_COULD_SIGN_IN]);
    expect(findings.warnings).toContain(NOBODY_CAN_REGISTER);
  });

  it.each(["local", "test", "e2e", "ci"] as const)(
    "is nothing with the %s target",
    (targetEnv) => {
      expect(
        findingsFor({
          targetEnv,
          mailProvider: "smtp",
          requiredSignupField: true,
        }),
      ).toEqual({ errors: [], warnings: [] });
    },
  );

  it.each(["production", "staging"] as const)(
    "is nothing in %s when passwords are on",
    (targetEnv) => {
      expect(
        findingsFor({
          settings: { ...PASSWORDS_OFF, passwordEnabled: true },
          targetEnv,
          mailProvider: "smtp",
          requiredSignupField: true,
        }),
      ).toEqual({ errors: [], warnings: [] });
    },
  );
});

describe("verifyAuthOnStartup with passwords off", () => {
  function startupOutput(requiredSignupField: boolean) {
    const io = { warn: vi.fn(), error: vi.fn(), exit: vi.fn() };
    verifyAuthOnStartup({
      source: {
        NODE_ENV: "production",
        TARGET_ENV: "production",
        DATABASE_URL: "postgresql://localhost:5432/app",
        BETTER_AUTH_SECRET: "k".repeat(40),
        APP_URL: "https://app.example.com",
        EMAIL_FROM: "Gato Project <noreply@example.com>",
        SMTP_URL: "smtp://mail.internal:587",
        STORAGE_PROVIDER: "local",
        STORAGE_LOCAL_PATH: "/var/lib/app/uploads",
        ENCRYPTION_MASTER_KEY: "cd".repeat(32),
        API_KEY_PEPPER: "q".repeat(40),
        REDIS_URL: "redis://redis.internal:6379",
      },
      io,
      moduleSchemas: [],
      options: {},
      settings: PASSWORDS_OFF,
      requiredSignupField,
    });
    return {
      warnings: io.warn.mock.calls,
      errors: io.error.mock.calls,
      exits: io.exit.mock.calls,
    };
  }

  it("prints the required sign-up field warning and keeps running", () => {
    expect(startupOutput(true)).toEqual({
      warnings: [[NOBODY_CAN_REGISTER]],
      errors: [],
      exits: [],
    });
  });

  it("prints nothing without a required sign-up field", () => {
    expect(startupOutput(false)).toEqual({
      warnings: [],
      errors: [],
      exits: [],
    });
  });
});
