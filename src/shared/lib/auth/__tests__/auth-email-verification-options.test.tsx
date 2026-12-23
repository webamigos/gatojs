// @vitest-environment node
import type { BetterAuthOptions } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { MailCapture } from "@/shared/lib/mail/testing";

const { mockEnv, config, mockLogger } = vi.hoisted(() => ({
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "https://app.example.com",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
    MAIL_PROVIDER: undefined as string | undefined,
    SMTP_URL: "smtp://127.0.0.1:1025" as string | undefined,
    SMTP_HOST: undefined as string | undefined,
    SMTP_PORT: 587,
    SMTP_SECURE: false,
    EMAIL_FROM: "Gato Project <noreply@example.com>",
    TARGET_ENV: "test",
  },
  config: { current: {} as Record<string, unknown> },
  mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme App", slug: "acme-app" },
}));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  get gatoConfig() {
    return config.current;
  },
  env: mockEnv,
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  signupFieldDefinitions: [],
  signupHandlers: [],
}));
vi.mock("@/gato.config", () => ({
  get default() {
    return config.current;
  },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: { organization: { findFirst: async () => null } },
  authPrisma: { organization: { findFirst: async () => null } },
}));

type VerificationHook = (
  data: {
    user: { id: string; email: string; name: string; emailVerified: boolean };
    url: string;
    token: string;
  },
  request?: Request,
) => Promise<void>;

const VERIFY_URL =
  "https://app.example.com/api/auth/verify-email?token=tok123&callbackURL=%2Fsign-in%3Fverified%3D1";

const flat = (value: string) => value.replace(/\s+/g, " ");

async function optionsFor(
  gatoConfig: Record<string, unknown>,
): Promise<BetterAuthOptions> {
  config.current = gatoConfig;
  vi.resetModules();
  const { auth } = await import("../index");
  return auth.options as BetterAuthOptions;
}

async function hookFor(
  gatoConfig: Record<string, unknown>,
): Promise<{ hook: VerificationHook; outbox: MailCapture }> {
  const options = await optionsFor(gatoConfig);
  const hook = options.emailVerification
    ?.sendVerificationEmail as unknown as VerificationHook;
  expect(typeof hook).toBe("function");
  const { captureMail } = await import("@/shared/lib/mail/testing");
  outbox = captureMail();
  return { hook, outbox };
}

function verificationData() {
  return {
    user: {
      id: "0b6f4c3e-8d2a-4c1e-9f7b-2a5d6e8f9a10",
      email: "ada@example.com",
      name: "Ada",
      emailVerified: false,
    },
    url: VERIFY_URL,
    token: "tok123",
  };
}

function enRequest() {
  return new Request("https://app.example.com/api/auth/sign-up/email", {
    headers: { cookie: "NEXT_LOCALE=en" },
  });
}

let outbox: MailCapture | null = null;

beforeEach(() => {
  config.current = {};
  mockLogger.error.mockReset();
});

afterEach(() => {
  outbox?.restore();
  outbox = null;
});

describe("better-auth options with auth.emailVerification required", () => {
  it("requires a verified email for email and password sign-in", async () => {
    const options = await optionsFor({
      auth: { emailVerification: "required" },
    });

    expect(options.emailAndPassword?.requireEmailVerification).toBe(true);
  });

  it("sends on sign-up and on sign-in, never signs in after verifying, and keeps a link for 24 hours", async () => {
    const options = await optionsFor({
      auth: { emailVerification: "required" },
    });

    expect(options.emailVerification).toMatchObject({
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: false,
      expiresIn: 86400,
    });
    expect(typeof options.emailVerification?.sendVerificationEmail).toBe(
      "function",
    );
  });

  it("limits send-verification-email to 3 requests per 60 seconds", async () => {
    const options = await optionsFor({
      auth: { emailVerification: "required" },
    });

    expect(
      options.rateLimit?.customRules?.["/send-verification-email"],
    ).toEqual({ window: 60, max: 3 });
  });

  it("keeps the other email and password options", async () => {
    const options = await optionsFor({
      auth: { emailVerification: "required" },
    });

    expect(options.emailAndPassword).toMatchObject({
      enabled: true,
      autoSignIn: false,
      revokeSessionsOnPasswordReset: true,
      minPasswordLength: 8,
    });
  });
});

describe.each([
  ["the default config", {}],
  ["auth.emailVerification off", { auth: { emailVerification: "off" } }],
])("better-auth options with %s", (_label, gatoConfig) => {
  it("does not require a verified email", async () => {
    const options = await optionsFor(gatoConfig);

    expect(options.emailAndPassword?.requireEmailVerification).not.toBe(true);
  });

  it("sends no verification mail on sign-up or sign-in", async () => {
    const options = await optionsFor(gatoConfig);

    expect(options.emailVerification?.sendVerificationEmail).toBeUndefined();
    expect(options.emailVerification?.sendOnSignUp).not.toBe(true);
    expect(options.emailVerification?.sendOnSignIn).not.toBe(true);
  });
});

describe("the verification mail", () => {
  it("sends nothing to a user who is already verified, such as an admin invitee", async () => {
    const { hook, outbox: sent } = await hookFor({
      auth: { emailVerification: "required" },
    });
    const data = verificationData();

    await hook(
      { ...data, user: { ...data.user, emailVerified: true } },
      enRequest(),
    );

    expect(sent.sent).toEqual([]);
  });

  it("a request with NEXT_LOCALE=en sends one direct, sensitive en mail with the link", async () => {
    const { hook, outbox: sent } = await hookFor({
      auth: { emailVerification: "required" },
    });

    await hook(verificationData(), enRequest());

    expect(sent.sent).toHaveLength(1);
    expect(sent.sent[0]).toMatchObject({
      to: "ada@example.com",
      templateId: "auth.email-verification",
      locale: "en",
      subject: "Confirm your email address",
      delivery: "direct",
      sensitive: true,
      error: null,
    });
    expect(sent.sent[0]?.html).toContain("verify-email?token=tok123");
    expect(sent.sent[0]?.html).toContain('lang="en"');
    expect(sent.sent[0]?.text).toContain("verify-email?token=tok123");
  });

  it("the en mail has the intro, the button and the footer", async () => {
    const { hook, outbox: sent } = await hookFor({
      auth: { emailVerification: "required" },
    });

    await hook(verificationData(), enRequest());

    const text = flat(sent.sent[0]?.text ?? "");
    expect(text).toContain(
      "Confirm that this address belongs to you to finish creating your account.",
    );
    expect(text).toContain("Confirm email address");
    expect(text).toContain(
      "If you did not create an account, ignore this message. The link expires in 24 hours.",
    );
    expect(sent.sent[0]?.html).not.toContain("Potwierdź");
  });

  it("no request sends the pl mail with the pl subject, intro, button and footer", async () => {
    const { hook, outbox: sent } = await hookFor({
      auth: { emailVerification: "required" },
    });

    await hook(verificationData());

    expect(sent.sent[0]).toMatchObject({
      locale: "pl",
      subject: "Potwierdź adres e-mail",
      templateId: "auth.email-verification",
      sensitive: true,
    });
    const text = flat(sent.sent[0]?.text ?? "");
    expect(text).toContain(
      "Potwierdź, że ten adres należy do Ciebie, aby dokończyć zakładanie konta.",
    );
    expect(text).toContain("Potwierdź adres e-mail");
    expect(text).toContain(
      "Jeśli nie zakładasz konta, zignoruj tę wiadomość. Link wygasa po 24 godzinach.",
    );
    expect(sent.sent[0]?.html).toContain('lang="pl"');
  });

  it("a foreign callbackURL in the verify link is replaced by the sign-in page", async () => {
    const { hook, outbox: sent } = await hookFor({
      auth: { emailVerification: "required" },
    });

    await hook(
      {
        ...verificationData(),
        url: "https://app.example.com/api/auth/verify-email?token=tok123&callbackURL=https%3A%2F%2Fevil.example%2F",
      },
      enRequest(),
    );

    const text = sent.sent[0]?.text ?? "";
    expect(text).toContain("callbackURL=%2Fsign-in%3Fverified%3D1");
    expect(text).not.toContain("evil.example");
  });

  it("a replacement under modules.auth.emails renders instead of the core template", async () => {
    const { defineEmail } = await import("@/shared/lib/mail/define-email");
    const replacement = defineEmail({
      id: "auth.email-verification",
      props: z.unknown(),
      sensitive: true,
      subject: () => "Custom verification",
      render: () => <p>Custom verification body</p>,
    });
    const { hook, outbox: sent } = await hookFor({
      auth: { emailVerification: "required" },
      modules: {
        auth: {
          emails: {
            "auth.email-verification": {
              replace: async () => ({ default: replacement }),
            },
          },
        },
      },
    });

    await hook(verificationData(), enRequest());

    expect(sent.sent).toHaveLength(1);
    expect(sent.sent[0]).toMatchObject({
      to: "ada@example.com",
      templateId: "auth.email-verification",
      subject: "Custom verification",
    });
    expect(sent.sent[0]?.html).toContain("Custom verification body");
    expect(sent.sent[0]?.html).not.toContain("Confirm email address");
  });
});
