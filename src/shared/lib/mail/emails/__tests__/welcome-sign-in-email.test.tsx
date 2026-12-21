// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: "console" as string | undefined,
  SMTP_URL: undefined as string | undefined,
  SMTP_HOST: undefined as string | undefined,
  SMTP_PORT: 587,
  SMTP_USER: undefined as string | undefined,
  SMTP_PASS: undefined as string | undefined,
  SMTP_SECURE: false,
  EMAIL_FROM: "Acme <noreply@example.com>",
  APP_URL: "https://app.example.com",
  TARGET_ENV: "test" as string,
}));

vi.mock("@/shared/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/env", () => ({ env: envMock, gatoConfig: {} }));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme", slug: "acme" },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: { organization: { findFirst: async () => null } },
}));

type Mail = typeof import("@/shared/lib/mail");
type Emails = typeof import("@/shared/lib/mail/emails");
type Testing = typeof import("@/shared/lib/mail/testing");

const SIGN_IN_URL = "https://app.example.com/sign-in?email=ola%40example.com";
const SIGN_IN_HREF =
  'href="https://app.example.com/sign-in?email=ola%40example.com"';

let mail: Mail;
let emails: Emails;
let testing: Testing;
let capture: ReturnType<Testing["captureMail"]> | null = null;

const flat = (value: string) => value.replace(/\s+/g, " ");

async function send(locale: "pl" | "en", name?: string) {
  capture = testing.captureMail();
  await mail.sendEmail({
    template: emails.welcomeSignInEmail,
    to: "ola@example.com",
    props: { ...(name === undefined ? {} : { name }), signInUrl: SIGN_IN_URL },
    locale,
  });
  return capture.sent[0];
}

beforeEach(async () => {
  vi.resetModules();
  mail = await import("@/shared/lib/mail");
  emails = await import("@/shared/lib/mail/emails");
  testing = await import("@/shared/lib/mail/testing");
});

afterEach(() => {
  capture?.restore();
  capture = null;
});

describe("users.welcome-sign-in mail", () => {
  it("pl with a name: subject, greeting, body, button to the sign-in page and footer", async () => {
    const entry = await send("pl", "Ola");

    expect(entry).toMatchObject({
      templateId: "users.welcome-sign-in",
      to: "ola@example.com",
      locale: "pl",
      subject: "Witaj w Acme",
      sensitive: false,
    });
    const html = flat(entry?.html ?? "");
    expect(html).toContain("Cześć Ola,");
    expect(html).toContain(SIGN_IN_HREF);
    expect(html).toContain("Zaloguj się</");
    const text = flat(entry?.text ?? "");
    expect(text).toContain(
      "Masz konto w Acme. Zaloguj się swoim adresem e-mail, a wyślemy Ci link do logowania.",
    );
    expect(text).toContain(SIGN_IN_URL);
    expect(text).toContain(
      "Jeśli nie spodziewałeś się tej wiadomości, zignoruj ją.",
    );
  });

  it("en with a name: subject, greeting, body, button to the sign-in page and footer", async () => {
    const entry = await send("en", "Ola");

    expect(entry?.subject).toBe("Welcome to Acme");
    const html = flat(entry?.html ?? "");
    expect(html).toContain("Hi Ola,");
    expect(html).toContain(SIGN_IN_HREF);
    expect(html).toContain("Sign in</");
    const text = flat(entry?.text ?? "");
    expect(text).toContain(
      "You have an account in Acme. Sign in with your email address and we will send you a sign-in link.",
    );
    expect(text).toContain("If you did not expect this message, ignore it.");
  });

  it.each([
    ["pl", "Cześć,"],
    ["en", "Hi,"],
  ] as const)("%s without a name: the plain greeting", async (locale, text) => {
    const entry = await send(locale);

    expect(flat(entry?.text ?? "")).toContain(text);
    expect(entry?.text).not.toContain("undefined");
  });

  it.each(["not a url", "", "/sign-in"])(
    "props signInUrl %j rejects with MailPropsError and sends nothing",
    async (signInUrl) => {
      capture = testing.captureMail();

      await expect(
        mail.sendEmail({
          template: emails.welcomeSignInEmail,
          to: "ola@example.com",
          props: { signInUrl },
          locale: "en",
        }),
      ).rejects.toMatchObject({
        name: "MailPropsError",
        code: "mail.invalid-props",
      });
      expect(capture.sent).toEqual([]);
    },
  );
});
