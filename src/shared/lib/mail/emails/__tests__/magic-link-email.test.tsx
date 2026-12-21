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
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  APP_URL: "https://app.example.com",
  TARGET_ENV: "test" as string,
}));

vi.mock("@/shared/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/env", () => ({ env: envMock, gatoConfig: {} }));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Gato Project", slug: "gato-project" },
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

const SIGN_IN_URL = "https://app.example.com/en/magic-link?token=abc&next=%2F";
const SIGN_IN_HREF =
  'href="https://app.example.com/en/magic-link?token=abc&amp;next=%2F"';

let mail: Mail;
let emails: Emails;
let testing: Testing;
let capture: ReturnType<Testing["captureMail"]> | null = null;

const flat = (value: string) => value.replace(/\s+/g, " ");

async function send(locale: "pl" | "en", expiresInMinutes = 15) {
  capture = testing.captureMail();
  await mail.sendEmail({
    template: emails.magicLinkEmail,
    to: "known@example.com",
    props: { signInUrl: SIGN_IN_URL, expiresInMinutes },
    locale,
  });
  const entry = capture.sent[0];
  capture.restore();
  capture = null;
  return entry;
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

describe("auth.magic-link mail", () => {
  it("is a sensitive template with the id auth.magic-link", () => {
    expect(emails.magicLinkEmail.sensitive).toBe(true);
    expect(emails.magicLinkEmail.id).toBe("auth.magic-link");
  });

  it("en: subject, intro, a Sign in button to the link and the 15-minute footer", async () => {
    const entry = await send("en");

    expect(entry?.templateId).toBe("auth.magic-link");
    expect(entry?.subject).toBe("Your sign-in link");
    expect(flat(entry?.html ?? "")).toContain(
      "Click the button below to sign in.",
    );
    expect(entry?.html).toContain(SIGN_IN_HREF);
    expect(entry?.html).toContain("Sign in");
    expect(entry?.text).toContain(SIGN_IN_URL);
    expect(flat(entry?.html ?? "")).toContain(
      "The link works once, for 15 minutes.",
    );
    expect(entry?.sensitive).toBe(true);
  });

  it("pl: subject and the 15-minute footer in Polish", async () => {
    const entry = await send("pl");

    expect(entry?.subject).toBe("Twój link do logowania");
    expect(flat(entry?.html ?? "")).toContain(
      "Link działa jeden raz, przez 15 minut.",
    );
    expect(entry?.html).toContain(SIGN_IN_HREF);
    expect(entry?.html).toContain("Zaloguj się");
  });

  it("pl: 22 minutes use the few form", async () => {
    const entry = await send("pl", 22);

    expect(flat(entry?.html ?? "")).toContain(
      "Link działa jeden raz, przez 22 minuty.",
    );
  });

  it("en: 1 minute uses the singular form", async () => {
    const entry = await send("en", 1);

    expect(flat(entry?.html ?? "")).toContain(
      "The link works once, for 1 minute.",
    );
  });

  it("en: the configured minutes reach the footer", async () => {
    const entry = await send("en", 30);

    expect(flat(entry?.html ?? "")).toContain(
      "The link works once, for 30 minutes.",
    );
  });
});
