import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type { MailProvider, TargetEnv } from "@gatojs/env";
import { authStartupFindings } from "@/shared/lib/auth/auth-startup-checks";
import type { AuthSettings } from "@/shared/lib/modules/gato-config-auth";

const MAIL_NEVER_ARRIVES =
  'auth.emailVerification is "required" but MAIL_PROVIDER is console: verification mail would never arrive';
const OPEN_GAP =
  'AUTH_PUBLIC_SIGNUP=true with MULTI_ORG=true and auth.emailVerification "off": anyone can sign up with another person\'s address; set auth.emailVerification to "required"';

const REQUIRED: AuthSettings = {
  passwordMinLength: 8,
  passwordEnabled: true,
  sessionExpiresInSeconds: 604800,
  sessionUpdateAgeSeconds: 86400,
  organizationMemberLimit: 10000,
  emailVerification: "required",
  socialProviders: [],
  socialSignInForSuperadmin: false,
  magicLink: null,
  twoFactorEnabled: false,
};

const OFF: AuthSettings = {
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

const NOTHING = { errors: [], warnings: [] };

describe("required verification without a real mail provider", () => {
  it("is an error in production", () => {
    expect(
      authStartupFindings({
        settings: REQUIRED,
        targetEnv: "production",
        mailProvider: "console",
        publicSignup: false,
        multiOrg: false,
        requiredSignupField: false,
      }),
    ).toEqual({ errors: [MAIL_NEVER_ARRIVES], warnings: [] });
  });

  it("is a warning in staging", () => {
    expect(
      authStartupFindings({
        settings: REQUIRED,
        targetEnv: "staging",
        mailProvider: "console",
        publicSignup: false,
        multiOrg: false,
        requiredSignupField: false,
      }),
    ).toEqual({ errors: [], warnings: [MAIL_NEVER_ARRIVES] });
  });

  it("is nothing locally", () => {
    expect(
      authStartupFindings({
        settings: REQUIRED,
        targetEnv: "local",
        mailProvider: "console",
        publicSignup: false,
        multiOrg: false,
        requiredSignupField: false,
      }),
    ).toEqual(NOTHING);
  });

  it("is nothing in production with SMTP", () => {
    expect(
      authStartupFindings({
        settings: REQUIRED,
        targetEnv: "production",
        mailProvider: "smtp",
        publicSignup: false,
        multiOrg: false,
        requiredSignupField: false,
      }),
    ).toEqual(NOTHING);
  });

  it("is nothing in production with console mail when verification is off", () => {
    expect(
      authStartupFindings({
        settings: OFF,
        targetEnv: "production",
        mailProvider: "console",
        publicSignup: false,
        multiOrg: false,
        requiredSignupField: false,
      }),
    ).toEqual(NOTHING);
  });

  it("stays an error in production with public multi-org sign-up and adds no gap warning", () => {
    expect(
      authStartupFindings({
        settings: REQUIRED,
        targetEnv: "production",
        mailProvider: "console",
        publicSignup: true,
        multiOrg: true,
        requiredSignupField: false,
      }),
    ).toEqual({ errors: [MAIL_NEVER_ARRIVES], warnings: [] });
  });
});

describe("public multi-org sign-up with verification off", () => {
  it("is a warning in production, never an error", () => {
    expect(
      authStartupFindings({
        settings: OFF,
        targetEnv: "production",
        mailProvider: "smtp",
        publicSignup: true,
        multiOrg: true,
        requiredSignupField: false,
      }),
    ).toEqual({ errors: [], warnings: [OPEN_GAP] });
  });

  it("is the same warning in staging", () => {
    expect(
      authStartupFindings({
        settings: OFF,
        targetEnv: "staging",
        mailProvider: "smtp",
        publicSignup: true,
        multiOrg: true,
        requiredSignupField: false,
      }),
    ).toEqual({ errors: [], warnings: [OPEN_GAP] });
  });

  it("is the same warning in production with console mail", () => {
    expect(
      authStartupFindings({
        settings: OFF,
        targetEnv: "production",
        mailProvider: "console",
        publicSignup: true,
        multiOrg: true,
        requiredSignupField: false,
      }),
    ).toEqual({ errors: [], warnings: [OPEN_GAP] });
  });

  it("is nothing locally", () => {
    expect(
      authStartupFindings({
        settings: OFF,
        targetEnv: "local",
        mailProvider: "smtp",
        publicSignup: true,
        multiOrg: true,
        requiredSignupField: false,
      }),
    ).toEqual(NOTHING);
  });

  it("is nothing without public sign-up", () => {
    expect(
      authStartupFindings({
        settings: OFF,
        targetEnv: "production",
        mailProvider: "smtp",
        publicSignup: false,
        multiOrg: true,
        requiredSignupField: false,
      }),
    ).toEqual(NOTHING);
  });

  it("is nothing with a single organization", () => {
    expect(
      authStartupFindings({
        settings: OFF,
        targetEnv: "production",
        mailProvider: "smtp",
        publicSignup: true,
        multiOrg: false,
        requiredSignupField: false,
      }),
    ).toEqual(NOTHING);
  });

  it("is nothing in staging without public sign-up and with a single organization", () => {
    expect(
      authStartupFindings({
        settings: OFF,
        targetEnv: "staging",
        mailProvider: "smtp",
        publicSignup: false,
        multiOrg: false,
        requiredSignupField: false,
      }),
    ).toEqual(NOTHING);
  });

  it("is nothing when verification is required", () => {
    expect(
      authStartupFindings({
        settings: REQUIRED,
        targetEnv: "production",
        mailProvider: "smtp",
        publicSignup: true,
        multiOrg: true,
        requiredSignupField: false,
      }),
    ).toEqual(NOTHING);
  });
});

const settingsArbitrary = fc.constantFrom(REQUIRED, OFF);
const mailProviderArbitrary = fc.constantFrom<MailProvider | null>(
  "smtp",
  "console",
  null,
);

describe("authStartupFindings invariants", () => {
  test.prop([
    settingsArbitrary,
    fc.constantFrom<TargetEnv>("local", "test", "e2e", "ci"),
    mailProviderArbitrary,
    fc.boolean(),
    fc.boolean(),
    fc.boolean(),
  ])(
    "finds nothing outside staging and production",
    (
      settings,
      targetEnv,
      mailProvider,
      publicSignup,
      multiOrg,
      requiredSignupField,
    ) => {
      expect(
        authStartupFindings({
          settings,
          targetEnv,
          mailProvider,
          publicSignup,
          multiOrg,
          requiredSignupField,
        }),
      ).toEqual(NOTHING);
    },
  );

  test.prop([
    settingsArbitrary,
    mailProviderArbitrary,
    fc.boolean(),
    fc.boolean(),
    fc.boolean(),
  ])(
    "never reports an error in staging",
    (settings, mailProvider, publicSignup, multiOrg, requiredSignupField) => {
      expect(
        authStartupFindings({
          settings,
          targetEnv: "staging",
          mailProvider,
          publicSignup,
          multiOrg,
          requiredSignupField,
        }).errors,
      ).toEqual([]);
    },
  );

  test.prop([
    fc.constantFrom<TargetEnv>("staging", "production"),
    fc.boolean(),
    fc.boolean(),
    fc.boolean(),
  ])(
    "finds nothing with SMTP when public multi-org sign-up is not open",
    (targetEnv, publicSignup, multiOrg, requiredSignupField) => {
      fc.pre(!(publicSignup && multiOrg));
      expect(
        authStartupFindings({
          settings: OFF,
          targetEnv,
          mailProvider: "smtp",
          publicSignup,
          multiOrg,
          requiredSignupField,
        }),
      ).toEqual(NOTHING);
      expect(
        authStartupFindings({
          settings: REQUIRED,
          targetEnv,
          mailProvider: "smtp",
          publicSignup,
          multiOrg,
          requiredSignupField,
        }),
      ).toEqual(NOTHING);
    },
  );
});
