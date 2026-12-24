// @vitest-environment node
import { verifyEnvOnStartup, type EnvSource } from "@gatojs/env";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { AuthStartupCheckInput } from "@/shared/lib/auth/auth-startup-checks";
import { verifyAtBuild } from "@/shared/lib/env-check/verify-at-build";
import type { AuthSettings } from "@/shared/lib/modules/gato-config-auth";

const SETTINGS: AuthSettings = {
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
  ...SETTINGS,
  emailVerification: "required",
};

const valid: EnvSource = {
  TARGET_ENV: "production",
  DATABASE_URL: "postgresql://localhost:5432/app",
  BETTER_AUTH_SECRET: "k".repeat(40),
  APP_URL: "https://app.example.com",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  SMTP_URL: "smtp://mail.internal:587",
};
const withConsoleMail: EnvSource = {
  ...valid,
  SMTP_URL: undefined,
  MAIL_PROVIDER: "console",
};

const MAIL_NEVER_ARRIVES =
  'auth.emailVerification is "required" but MAIL_PROVIDER is console: verification mail would never arrive';
const INVALID_APP_URL =
  "Invalid environment variables (1):\n- APP_URL: Invalid URL";
const EXAMPLE_SECRET_REPORT =
  "Invalid environment variables (1):\n- BETTER_AUTH_SECRET: must not be the .env.example value in staging or production";
const DATABASE_URL_NOT_SET =
  "Environment variables not set during the build (1), checked again at startup:\n- DATABASE_URL: Invalid input: expected string, received undefined";

const MODES = ["tolerant", "strict"] as const;

function createIo() {
  return {
    warn: vi.fn<(message: string) => void>(),
    error: vi.fn<(message: string) => void>(),
    exit: vi.fn<(code: number) => void>(),
  };
}

function outputOf(
  mode: "tolerant" | "strict",
  source: EnvSource,
  input: Partial<AuthStartupCheckInput> = {},
) {
  const io = createIo();
  verifyAtBuild(
    {
      source,
      io,
      moduleSchemas: [],
      options: {},
      settings: SETTINGS,
      requiredSignupField: false,
      authPluginIds: [],
      ...input,
    },
    mode,
  );
  return {
    warnings: io.warn.mock.calls,
    errors: io.error.mock.calls,
    exits: io.exit.mock.calls,
  };
}

describe.each(MODES)(
  "verifyAtBuild (%s) with a complete environment",
  (mode) => {
    it("prints nothing for valid variables", () => {
      expect(outputOf(mode, valid)).toEqual({
        warnings: [],
        errors: [],
        exits: [],
      });
    });

    it("prints the startup warning for staging without a mail provider", () => {
      expect(
        outputOf(mode, {
          ...valid,
          TARGET_ENV: "staging",
          SMTP_URL: undefined,
        }),
      ).toEqual({
        warnings: [
          ["no mail provider configured for staging: mail is only logged"],
        ],
        errors: [],
        exits: [],
      });
    });

    it("fails an invalid value with the startup report", () => {
      const source = { ...valid, APP_URL: "not a url" };
      const startupIo = createIo();
      verifyEnvOnStartup(source, startupIo, []);

      expect(outputOf(mode, source)).toEqual({
        warnings: [],
        errors: [[INVALID_APP_URL]],
        exits: [[1]],
      });
      expect(startupIo.error.mock.calls).toEqual([[INVALID_APP_URL]]);
    });

    it("fails an auth setting that cannot work", () => {
      expect(
        outputOf(mode, withConsoleMail, { settings: VERIFICATION_REQUIRED }),
      ).toEqual({ warnings: [], errors: [[MAIL_NEVER_ARRIVES]], exits: [[1]] });
    });
  },
);

describe("verifyAtBuild with an unset variable", () => {
  const withoutDatabase = { ...valid, DATABASE_URL: undefined };

  it("tolerant only warns", () => {
    expect(outputOf("tolerant", withoutDatabase)).toEqual({
      warnings: [[DATABASE_URL_NOT_SET]],
      errors: [],
      exits: [],
    });
  });

  it("strict fails with the startup report", () => {
    expect(outputOf("strict", withoutDatabase)).toEqual({
      warnings: [],
      errors: [
        [
          "Invalid environment variables (1):\n- DATABASE_URL: Invalid input: expected string, received undefined",
        ],
      ],
      exits: [[1]],
    });
  });

  it("tolerant splits invalid from missing and skips the auth check", () => {
    expect(
      outputOf(
        "tolerant",
        { ...withConsoleMail, DATABASE_URL: undefined, APP_URL: "not a url" },
        { settings: VERIFICATION_REQUIRED },
      ),
    ).toEqual({
      warnings: [[DATABASE_URL_NOT_SET]],
      errors: [[INVALID_APP_URL]],
      exits: [[1]],
    });
  });

  it("tolerant still fails an auth setting that cannot work", () => {
    expect(
      outputOf(
        "tolerant",
        { ...withConsoleMail, DATABASE_URL: undefined },
        { settings: VERIFICATION_REQUIRED },
      ),
    ).toEqual({
      warnings: [[DATABASE_URL_NOT_SET]],
      errors: [[MAIL_NEVER_ARRIVES]],
      exits: [[1]],
    });
  });
});

describe.each(MODES)(
  "verifyAtBuild (%s) checks the production server",
  (mode) => {
    const exampleSecret = {
      ...valid,
      TARGET_ENV: undefined,
      BETTER_AUTH_SECRET: "change-me-to-a-random-string-of-at-least-32-chars",
    };

    it.each([undefined, "development", "test"])(
      "applies production rules with NODE_ENV %j",
      (nodeEnv) => {
        expect(outputOf(mode, { ...exampleSecret, NODE_ENV: nodeEnv })).toEqual(
          {
            warnings: [],
            errors: [[EXAMPLE_SECRET_REPORT]],
            exits: [[1]],
          },
        );
      },
    );

    it("still checks the variables in the Next.js build phase", () => {
      expect(
        outputOf(mode, {
          ...valid,
          APP_URL: "not a url",
          NEXT_PHASE: "phase-production-build",
        }),
      ).toEqual({ warnings: [], errors: [[INVALID_APP_URL]], exits: [[1]] });
    });

    it("still checks the auth settings in the Next.js build phase", () => {
      expect(
        outputOf(
          mode,
          { ...withConsoleMail, NEXT_PHASE: "phase-production-build" },
          { settings: VERIFICATION_REQUIRED },
        ),
      ).toEqual({ warnings: [], errors: [[MAIL_NEVER_ARRIVES]], exits: [[1]] });
    });

    it("prints a fixed message when a rule throws a value that is not an Error", () => {
      const throwing = z.unknown().superRefine(() => {
        throw "canary-value";
      });

      expect(outputOf(mode, valid, { moduleSchemas: [throwing] })).toEqual({
        warnings: [],
        errors: [
          [
            "The build environment check failed: a rule threw a value that is not an Error",
          ],
        ],
        exits: [[1]],
      });
    });

    it("names only the error type when a rule throws", () => {
      const throwing = z.unknown().superRefine(() => {
        throw new TypeError("canary-value");
      });
      const output = outputOf(mode, valid, { moduleSchemas: [throwing] });

      expect(output).toEqual({
        warnings: [],
        errors: [
          ["The build environment check failed: a rule threw TypeError"],
        ],
        exits: [[1]],
      });
    });
  },
);
