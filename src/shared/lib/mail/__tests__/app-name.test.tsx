// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));
const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: undefined as string | undefined,
  SMTP_URL: "smtp://127.0.0.1:1025" as string | undefined,
  SMTP_HOST: undefined as string | undefined,
  SMTP_PORT: 587,
  SMTP_USER: undefined as string | undefined,
  SMTP_PASS: undefined as string | undefined,
  SMTP_SECURE: false,
  EMAIL_FROM: "Mailer <noreply@example.com>",
  APP_URL: "https://app.example.com",
  TARGET_ENV: "test" as string,
}));
const configFile = vi.hoisted(() => ({}) as Record<string, unknown>);

vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/gato.config", () => ({ default: configFile }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: configFile,
}));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Gato Project", slug: "gato-project" },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: { organization: { findFirst: async () => null } },
}));

type Mail = typeof import("@/shared/lib/mail");
type Testing = typeof import("@/shared/lib/mail/testing");
type Emails = typeof import("@/shared/lib/mail/emails");

let mail: Mail;
let testing: Testing;
let emails: Emails;
let capture: ReturnType<Testing["captureMail"]>;

const WELCOME_URL =
  "https://app.example.com/api/auth/reset-password/tokWelcome?callbackURL=%2Fset-password";
const RESET_URL = "https://app.example.com/reset-password/tok123";

const flat = (value: string) => value.replace(/\s+/g, " ");

async function load() {
  vi.resetModules();
  mail = await import("@/shared/lib/mail");
  testing = await import("@/shared/lib/mail/testing");
  emails = await import("@/shared/lib/mail/emails");
  capture = testing.captureMail();
}

async function sendWelcome(locale: "pl" | "en") {
  const result = await mail.sendEmail({
    template: emails.welcomeSetPasswordEmail,
    to: "new@example.com",
    props: { resetUrl: WELCOME_URL },
    locale,
  });
  expect(result.ok).toBe(true);
  return capture.sent[capture.sent.length - 1];
}

async function sendReset(locale: "pl" | "en") {
  const result = await mail.sendEmail({
    template: emails.passwordResetEmail,
    to: "ann@example.com",
    props: { resetUrl: RESET_URL },
    locale,
  });
  expect(result.ok).toBe(true);
  return capture.sent[capture.sent.length - 1];
}

describe("display name in mail", () => {
  beforeEach(() => {
    delete configFile.app;
  });

  afterEach(() => {
    capture?.restore();
  });

  describe("with app.name in gato.config.ts", () => {
    beforeEach(async () => {
      configFile.app = { name: "Acme" };
      await load();
    });

    it("the English welcome email subject and body use app.name", async () => {
      const entry = await sendWelcome("en");

      expect(entry?.subject).toBe("Welcome to Acme");
      expect(flat(entry?.text ?? "")).toContain(
        "An account has been created for you in Acme. To finish setting it up, set your password:",
      );
    });

    it("the Polish welcome email subject and body use app.name", async () => {
      const entry = await sendWelcome("pl");

      expect(entry?.subject).toBe("Witamy w Acme");
      expect(flat(entry?.text ?? "")).toContain(
        "Utworzono dla Ciebie konto w Acme. Aby dokończyć zakładanie konta, ustaw swoje hasło:",
      );
    });

    it("the welcome email html, preview included, never shows the creation-time name", async () => {
      const entry = await sendWelcome("en");

      expect(entry?.html).toContain("Welcome to Acme");
      expect(entry?.html).not.toContain("Gato Project");
    });

    it("the mail layout header and footer of another template show app.name", async () => {
      const entry = await sendReset("en");

      expect(entry?.html).toContain("Acme");
      expect(entry?.html).not.toContain("Gato Project");
    });

    it("the default mail layout outside sendEmail uses app.name", async () => {
      const { currentMailLayout } =
        await import("@/shared/lib/mail/layout-store");

      expect(currentMailLayout()).toMatchObject({
        projectName: "Acme",
        footer: "Acme",
      });
    });
  });

  describe("without app.name", () => {
    beforeEach(async () => {
      await load();
    });

    it("the welcome email subject uses the creation-time name", async () => {
      const entry = await sendWelcome("en");

      expect(entry?.subject).toBe("Welcome to Gato Project");
    });

    it("the default mail layout uses the creation-time name", async () => {
      const { currentMailLayout } =
        await import("@/shared/lib/mail/layout-store");

      expect(currentMailLayout()).toMatchObject({
        projectName: "Gato Project",
        footer: "Gato Project",
      });
    });
  });
});
