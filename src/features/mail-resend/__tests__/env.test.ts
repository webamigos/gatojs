// @vitest-environment node
import { describe, expect, it } from "vitest";
import { checkEnv } from "@gatojs/env";
import { envSchema, readMailResendEnv } from "../env";

const BASE = {
  DATABASE_URL: "postgres://user:pass@localhost:5432/app",
  BETTER_AUTH_SECRET: "k3Jd92Lm0PqRs7TuVw1XyZ4aBc6DeFgH",
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Acme <noreply@example.com>",
};

const RESEND = {
  id: "resend",
  module: "mail-resend",
  enabled: true,
  detectFrom: "RESEND_API_KEY",
};

describe("mail-resend envSchema", () => {
  it("accepts an environment without RESEND_API_KEY", () => {
    expect(envSchema.safeParse({}).success).toBe(true);
  });

  it("keeps RESEND_API_KEY in the parsed output", () => {
    const result = envSchema.safeParse({ RESEND_API_KEY: "re_1" });

    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({ RESEND_API_KEY: "re_1" });
  });
});

describe("mail-resend env through checkEnv", () => {
  it("requires RESEND_API_KEY when MAIL_PROVIDER is resend", () => {
    expect(
      checkEnv({ ...BASE, MAIL_PROVIDER: "resend" }, [envSchema], {
        mailTransports: [RESEND],
      }),
    ).toEqual({
      ok: false,
      issues: [
        {
          name: "RESEND_API_KEY",
          message: 'RESEND_API_KEY is required when MAIL_PROVIDER is "resend"',
        },
      ],
    });
  });

  it("treats a blank RESEND_API_KEY as missing when MAIL_PROVIDER is resend", () => {
    expect(
      checkEnv(
        { ...BASE, MAIL_PROVIDER: "resend", RESEND_API_KEY: "" },
        [envSchema],
        { mailTransports: [RESEND] },
      ),
    ).toEqual({
      ok: false,
      issues: [
        {
          name: "RESEND_API_KEY",
          message: 'RESEND_API_KEY is required when MAIL_PROVIDER is "resend"',
        },
      ],
    });
  });

  it("accepts MAIL_PROVIDER=resend with the key set", () => {
    expect(
      checkEnv(
        { ...BASE, MAIL_PROVIDER: "resend", RESEND_API_KEY: "re_1" },
        [envSchema],
        { mailTransports: [RESEND] },
      ).ok,
    ).toBe(true);
  });

  it("accepts RESEND_API_KEY alone, without MAIL_PROVIDER", () => {
    expect(
      checkEnv({ ...BASE, RESEND_API_KEY: "re_1" }, [envSchema], {
        mailTransports: [RESEND],
      }).ok,
    ).toBe(true);
  });

  it("does not ask for RESEND_API_KEY when another provider is selected", () => {
    expect(
      checkEnv(
        { ...BASE, MAIL_PROVIDER: "smtp", SMTP_URL: "smtp://localhost:1025" },
        [envSchema],
        { mailTransports: [RESEND] },
      ).ok,
    ).toBe(true);
  });

  it("reports the disabled module and nothing else when the module is disabled and MAIL_PROVIDER is resend", () => {
    expect(
      checkEnv(
        { ...BASE, MAIL_PROVIDER: "resend", RESEND_API_KEY: "re_1" },
        [envSchema],
        { mailTransports: [{ ...RESEND, enabled: false }] },
      ),
    ).toEqual({
      ok: false,
      issues: [
        {
          name: "MAIL_PROVIDER",
          message:
            'mail transport "resend" comes from module "mail-resend", which is disabled',
        },
      ],
    });
  });

  it("points a repository without the module at npm run gato -- add mail-resend when only RESEND_API_KEY is set", () => {
    expect(
      checkEnv({ ...BASE, RESEND_API_KEY: "re_1" }, [], {
        mailTransports: [],
      }),
    ).toEqual({
      ok: false,
      issues: [
        {
          name: "RESEND_API_KEY",
          message:
            'RESEND_API_KEY is read by module "mail-resend", which is not installed; run npm run gato -- add mail-resend',
        },
      ],
    });
  });

  it("points a repository without the module at npm run gato -- add mail-resend when MAIL_PROVIDER is resend", () => {
    expect(
      checkEnv({ ...BASE, MAIL_PROVIDER: "resend" }, [], {
        mailTransports: [],
      }),
    ).toEqual({
      ok: false,
      issues: [
        {
          name: "MAIL_PROVIDER",
          message:
            'mail transport "resend" is provided by module "mail-resend"; run npm run gato -- add mail-resend',
        },
      ],
    });
  });
});

describe("readMailResendEnv", () => {
  it("returns the API key from the given source", () => {
    expect(readMailResendEnv({ RESEND_API_KEY: "re_live_1" })).toEqual({
      apiKey: "re_live_1",
    });
  });

  it("reads process.env when no source is given", () => {
    const previous = process.env.RESEND_API_KEY;
    process.env.RESEND_API_KEY = "re_from_process";
    try {
      expect(readMailResendEnv()).toEqual({ apiKey: "re_from_process" });
    } finally {
      if (previous === undefined) {
        delete process.env.RESEND_API_KEY;
      } else {
        process.env.RESEND_API_KEY = previous;
      }
    }
  });

  it("throws when the key is missing instead of returning an undefined key", () => {
    expect(() => readMailResendEnv({})).toThrow("RESEND_API_KEY is not set");
  });

  it.each([[""], ["   "]])("throws for the blank key %j", (blank) => {
    expect(() => readMailResendEnv({ RESEND_API_KEY: blank })).toThrow(
      "RESEND_API_KEY is not set",
    );
  });

  it("returns the key without surrounding whitespace", () => {
    expect(readMailResendEnv({ RESEND_API_KEY: "  re_1 " })).toEqual({
      apiKey: "re_1",
    });
  });
});
