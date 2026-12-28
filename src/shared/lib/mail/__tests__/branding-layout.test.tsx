// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));
const info = vi.hoisted(() => vi.fn());
const error = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
const debug = vi.hoisted(() => vi.fn());
const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: undefined as string | undefined,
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
const registry = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
}));

vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info, error, warn, debug },
}));
vi.mock("@/env", () => ({
  env: envMock,
  get gatoConfig() {
    return registry.config;
  },
}));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  get gatoConfig() {
    return registry.config;
  },
}));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Northwind Mail Test", slug: "northwind-mail-test" },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: { organization: { findFirst: async () => null } },
}));

type Mail = typeof import("@/shared/lib/mail");
type Testing = typeof import("@/shared/lib/mail/testing");
type Layout = typeof import("@/shared/lib/mail/layout");
type Emails = typeof import("@/shared/lib/mail/emails");

let mail: Mail;
let testing: Testing;
let layout: Layout;
let emails: Emails;
let capture: ReturnType<Testing["captureMail"]>;

const RESET_URL = "https://app.example.com/reset-password/tok123";

const BRANDED = {
  branding: {
    email: {
      logo: { src: "/mail-logo.png", alt: "Acme", width: 120, height: 40 },
      colors: { accent: "#0a7cff" },
      footer: { en: "Acme Ltd, 1 Main St" },
    },
  },
};

async function sendReset(locale: "pl" | "en") {
  const result = await mail.sendEmail({
    template: emails.passwordResetEmail,
    to: "ann@example.com",
    props: { resetUrl: RESET_URL },
    locale,
  });
  expect(result.ok).toBe(true);
  return capture.sent[capture.sent.length - 1]?.html ?? "";
}

describe("branding in the email layout", () => {
  beforeEach(async () => {
    envMock.SMTP_URL = "smtp://127.0.0.1:1025";
    registry.config = {};
    vi.resetModules();
    mail = await import("@/shared/lib/mail");
    testing = await import("@/shared/lib/mail/testing");
    layout = await import("@/shared/lib/mail/layout");
    emails = await import("@/shared/lib/mail/emails");
    capture = testing.captureMail();
  });

  afterEach(() => {
    capture.restore();
  });

  it("renders the default colors, the project name and no logo without branding config", async () => {
    const html = await sendReset("pl");

    expect(html).toContain("#1a1a2e");
    expect(html).toContain("#525f7f");
    expect(html).toContain("Zresetuj hasło");
    expect(html).toContain("Northwind Mail Test");
    expect(html).not.toContain("<img");
  });

  it("renders the configured logo, accent color and footer", async () => {
    registry.config = BRANDED;

    const html = await sendReset("en");

    expect(html).toContain('src="https://app.example.com/mail-logo.png"');
    expect(html).toContain('alt="Acme"');
    expect(html).toContain("#0a7cff");
    expect(html).toContain("Acme Ltd, 1 Main St");
    expect(html).not.toContain("#1a1a2e");
  });

  it("falls back to the default locale footer in another locale", async () => {
    registry.config = {
      branding: { email: { footer: { pl: "Acme Sp. z o.o., ul. Główna 1" } } },
    };

    const html = await sendReset("en");

    expect(html).toContain("Acme Sp. z o.o., ul. Główna 1");
  });

  it("does not fall back to the English footer in the default locale", async () => {
    registry.config = BRANDED;

    const html = await sendReset("pl");

    expect(html).not.toContain("Acme Ltd, 1 Main St");
    expect(html).toContain("Northwind Mail Test");
    expect(html).toContain("Zresetuj hasło");
  });

  it("replaces every configured color and drops the default it replaced", async () => {
    registry.config = {
      branding: {
        email: {
          colors: {
            background: "#101010",
            surface: "#202020",
            text: "#303030",
            muted: "#404040",
            accent: "#505050",
            border: "#606060",
          },
        },
      },
    };

    const html = await sendReset("en");

    for (const color of [
      "#101010",
      "#202020",
      "#303030",
      "#404040",
      "#505050",
      "#606060",
    ]) {
      expect(html).toContain(color);
    }
    for (const color of [
      "#f6f9fc",
      "#525f7f",
      "#8898aa",
      "#e6ebf1",
      "#1a1a2e",
    ]) {
      expect(html).not.toContain(color);
    }
  });

  it("does not render an SVG app logo", async () => {
    registry.config = {
      branding: {
        logo: { src: "/logo.svg", alt: "Acme", width: 120, height: 40 },
      },
    };

    const html = await sendReset("en");

    expect(html).not.toContain("<img");
    expect(html).not.toContain("logo.svg");
  });

  it("uses a raster app logo when no email logo is configured", async () => {
    registry.config = {
      branding: {
        logo: { src: "/logo.png", alt: "Acme", width: 120, height: 40 },
      },
    };

    const html = await sendReset("en");

    expect(html).toContain('src="https://app.example.com/logo.png"');
  });

  it("escapes quotes in the logo alt text", async () => {
    registry.config = {
      branding: {
        email: {
          logo: {
            src: "/mail-logo.png",
            alt: 'Acme" onload="alert(1)',
            width: 120,
            height: 40,
          },
        },
      },
    };

    const html = await sendReset("en");

    expect(html).not.toContain('alt="Acme" onload');
  });

  it("applies the branding to every template of the same call, not only the first", async () => {
    registry.config = BRANDED;
    const custom = mail.defineEmail({
      id: "test.custom",
      props: z.object({}),
      subject: () => "Custom",
      render: ({ locale }) => (
        <layout.EmailLayout preview="Custom" locale={locale}>
          <layout.EmailButton href="https://shop.example.com/go">
            Go now
          </layout.EmailButton>
        </layout.EmailLayout>
      ),
    });

    await sendReset("en");
    await mail.sendEmail({
      template: custom,
      to: "ann@example.com",
      props: {},
      locale: "en",
    });

    const html = capture.sent[1]?.html ?? "";
    expect(html).toContain("#0a7cff");
    expect(html).toContain("Acme Ltd, 1 Main St");
    expect(html).toContain('href="https://shop.example.com/go"');
    expect(html).toContain("Go now");
  });

  it("reads the branding on every send, not once per process", async () => {
    await sendReset("en");
    registry.config = BRANDED;
    const second = await sendReset("en");

    expect(capture.sent[0]?.html).toContain("#1a1a2e");
    expect(second).toContain("#0a7cff");
    expect(second).not.toContain("#1a1a2e");
  });

  it("renders EmailButton with the default accent without branding", async () => {
    const custom = mail.defineEmail({
      id: "test.custom",
      props: z.object({}),
      subject: () => "Custom",
      render: ({ locale }) => (
        <layout.EmailLayout preview="Custom" locale={locale}>
          <layout.EmailButton href="https://shop.example.com/go">
            Go now
          </layout.EmailButton>
        </layout.EmailLayout>
      ),
    });

    await mail.sendEmail({
      template: custom,
      to: "ann@example.com",
      props: {},
      locale: "en",
    });

    expect(capture.sent[0]?.html).toContain("#1a1a2e");
    expect(capture.sent[0]?.html).toContain("Northwind Mail Test");
  });

  it("keeps the padding of EmailButton inside its full width, so it does not stick out of the mail", async () => {
    const custom = mail.defineEmail({
      id: "test.custom",
      props: z.object({}),
      subject: () => "Custom",
      render: ({ locale }) => (
        <layout.EmailLayout preview="Custom" locale={locale}>
          <layout.EmailButton href="https://shop.example.com/go">
            Go now
          </layout.EmailButton>
        </layout.EmailLayout>
      ),
    });

    await mail.sendEmail({
      template: custom,
      to: "ann@example.com",
      props: {},
      locale: "en",
    });

    const [button] =
      capture.sent[0]?.html.match(
        /<a [^>]*href="https:\/\/shop\.example\.com\/go"[^>]*>/,
      ) ?? [];
    expect(button).toContain("width:100%");
    expect(button).toContain("box-sizing:border-box");
  });
});
