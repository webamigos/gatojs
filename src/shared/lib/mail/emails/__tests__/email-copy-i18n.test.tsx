// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const info = vi.hoisted(() => vi.fn());
const error = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
const debug = vi.hoisted(() => vi.fn());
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
const registry = vi.hoisted(() => ({
  overrides: null as unknown,
  config: {} as Record<string, unknown>,
}));

vi.mock("@/shared/lib/logger", () => ({
  logger: { info, error, warn, debug },
}));
vi.mock("@/env", () => ({
  env: envMock,
  get gatoConfig() {
    return registry.config;
  },
}));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Gato Project", slug: "gato-project" },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/server-registry.generated", async () => {
  const { messageRegistry } = await import("@/test/message-registry");
  return {
    ...messageRegistry(),
    moduleJobs: [],
    moduleSchedules: [],
    jobRuntimes: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    get gatoConfig() {
      return registry.config;
    },
    get projectMessageOverrides() {
      return messageRegistry(registry.overrides).projectMessageOverrides;
    },
  };
});
vi.mock("@/shared/lib/prisma", () => ({
  prisma: { organization: { findFirst: async () => null } },
}));

type Mail = typeof import("@/shared/lib/mail");
type Emails = typeof import("@/shared/lib/mail/emails");
type Testing = typeof import("@/shared/lib/mail/testing");
type Notice = typeof import("@/features/users/emails/impersonation-notice");

let mail: Mail;
let emails: Emails;
let testing: Testing;
let notice: Notice["impersonationNoticeEmail"];
let capture: ReturnType<Testing["captureMail"]> | null;

const RESET_URL = "https://app.example.com/reset-password/tok123";
const WELCOME_URL =
  "https://app.example.com/api/auth/reset-password/tokWelcome?callbackURL=%2Fset-password";
const ACCEPT_URL = "https://app.example.com/accept-invitation/inv_1";

async function load() {
  vi.resetModules();
  mail = await import("@/shared/lib/mail");
  emails = await import("@/shared/lib/mail/emails");
  testing = await import("@/shared/lib/mail/testing");
  notice = (await import("@/features/users/emails/impersonation-notice"))
    .impersonationNoticeEmail;
}

async function withOverrides(overrides: unknown) {
  registry.overrides = overrides;
  await load();
}

function outbox() {
  capture = testing.captureMail();
  return capture;
}

async function sendReset(locale: "pl" | "en") {
  const sent = outbox();
  await mail.sendEmail({
    template: emails.passwordResetEmail,
    to: "ann@example.com",
    props: { resetUrl: RESET_URL },
    locale,
  });
  const entry = sent.sent[0];
  sent.restore();
  return entry;
}

async function sendInvitation(
  locale: "pl" | "en",
  props: { organizationName: string; inviterName?: string },
) {
  const sent = outbox();
  await mail.sendEmail({
    template: emails.organizationInvitationEmail,
    to: "bob@example.com",
    props: { acceptUrl: ACCEPT_URL, ...props },
    locale,
  });
  const entry = sent.sent[0];
  sent.restore();
  return entry;
}

async function sendWelcome(locale: "pl" | "en", name?: string) {
  const sent = outbox();
  await mail.sendEmail({
    template: emails.welcomeSetPasswordEmail,
    to: "new@example.com",
    props: { ...(name === undefined ? {} : { name }), resetUrl: WELCOME_URL },
    locale,
  });
  const entry = sent.sent[0];
  sent.restore();
  return entry;
}

async function sendNotice(
  locale: "pl" | "en",
  props: {
    actor: "service-team" | "administrator";
    contact?: string;
  },
) {
  const sent = outbox();
  await mail.sendEmail({
    template: notice,
    to: "target@example.com",
    props: {
      organizationName: "Acme",
      startedAt: "2026-12-15 10:00",
      latestEndAt: "2026-12-15 11:00",
      ...props,
    },
    locale,
  });
  const entry = sent.sent[0];
  sent.restore();
  return entry;
}

beforeEach(async () => {
  registry.overrides = null;
  registry.config = {};
  capture = null;
  await load();
});

afterEach(() => {
  capture?.restore();
});

describe("auth.password-reset copy from auth i18n", () => {
  it("pl: subject, intro and footer come from auth.emails.password-reset, delivery stays sensitive", async () => {
    const entry = await sendReset("pl");

    expect(entry?.subject).toBe("Zresetuj hasło");
    expect(entry?.html).toContain(
      "Otrzymaliśmy prośbę o zresetowanie hasła do Twojego konta.",
    );
    expect(entry?.html).toContain("Link wygaśnie za 48 godzin.");
    expect(entry?.sensitive).toBe(true);
  });

  it("en: subject and instruction", async () => {
    const entry = await sendReset("en");

    expect(entry?.subject).toBe("Reset your password");
    expect(entry?.html).toContain(
      "Click the button below to set a new password:",
    );
  });

  it("a project override of the en subject changes only that key and only in en", async () => {
    await withOverrides({
      en: {
        auth: {
          emails: { "password-reset": { subject: "Reset your Acme password" } },
        },
      },
    });

    const en = await sendReset("en");
    const pl = await sendReset("pl");

    expect(en?.subject).toBe("Reset your Acme password");
    expect(en?.html).toContain(
      "We received a request to reset the password for your account.",
    );
    expect(pl?.subject).toBe("Zresetuj hasło");
  });
});

describe("organizations.invitation copy from organizations i18n", () => {
  it("en with an inviter: subject and the inviter sentence", async () => {
    const entry = await sendInvitation("en", {
      organizationName: "Acme",
      inviterName: "Ann",
    });

    expect(entry?.subject).toBe("Invitation to Acme");
    expect(entry?.html).toContain("Ann invites you to the organization Acme.");
    expect(entry?.html).not.toContain(
      "You have been invited to the organization Acme.",
    );
  });

  it("en without an inviter: the plain invitation sentence", async () => {
    const entry = await sendInvitation("en", { organizationName: "Acme" });

    expect(entry?.html).toContain(
      "You have been invited to the organization Acme.",
    );
    expect(entry?.html).not.toContain("invites you");
  });

  it("pl without an inviter: the Polish invitation sentence", async () => {
    const entry = await sendInvitation("pl", { organizationName: "Acme" });

    expect(entry?.subject).toBe("Zaproszenie do Acme");
    expect(entry?.html).toContain("Zaproszono Cię do organizacji Acme.");
  });

  it("a line break in the organization name becomes a space in the subject", async () => {
    const entry = await sendInvitation("en", {
      organizationName: "Acme\nBcc: x@example.com",
    });

    expect(entry?.subject).toBe("Invitation to Acme Bcc: x@example.com");
  });

  it("a carriage return and line feed in the organization name also become one space", async () => {
    const entry = await sendInvitation("en", {
      organizationName: "Acme\r\nBcc: x@example.com",
    });

    expect(entry?.subject).toBe("Invitation to Acme Bcc: x@example.com");
  });

  it("ICU-looking text in the organization name is inserted, not parsed", async () => {
    const entry = await sendInvitation("en", {
      organizationName: "{x} 'quoted'",
    });

    expect(entry?.subject).toBe("Invitation to {x} 'quoted'");
  });

  it("a project override of the subject keeps the organizationName placeholder", async () => {
    await withOverrides({
      en: {
        organizations: {
          emails: {
            invitation: { subject: "Join {organizationName} on Acme" },
          },
        },
      },
    });

    const entry = await sendInvitation("en", { organizationName: "Beta" });

    expect(entry?.subject).toBe("Join Beta on Acme");
  });
});

describe("users.welcome copy from users i18n", () => {
  it("pl with a name: subject with the project name and a named greeting", async () => {
    const entry = await sendWelcome("pl", "Ola");

    expect(entry?.subject).toBe("Witamy w Gato Project");
    expect(entry?.html).toContain("Cześć Ola,");
  });

  it("pl without a name: the plain greeting", async () => {
    const entry = await sendWelcome("pl");

    expect(entry?.html).toContain("Cześć,");
    expect(entry?.html).not.toContain("Cześć Ola,");
  });

  it("en with a name: the English named greeting", async () => {
    const entry = await sendWelcome("en", "Ann");

    expect(entry?.subject).toBe("Welcome to Gato Project");
    expect(entry?.html).toContain("Hi Ann,");
  });

  it("en without a name: the English plain greeting", async () => {
    const entry = await sendWelcome("en");

    expect(entry?.html).toContain("Hi,");
    expect(entry?.html).not.toContain("Hi Ann,");
  });
});

describe("users.impersonation-notice copy from users i18n", () => {
  it("en service team with a contact: subject, sign-in, session end and contact sentences", async () => {
    const entry = await sendNotice("en", {
      actor: "service-team",
      contact: "help@example.com",
    });

    expect(entry?.subject).toBe("The support team signed in to your account");
    expect(entry?.html).toContain(
      "The support team signed in to your account 2026-12-15 10:00 in Acme.",
    );
    expect(entry?.html).toContain(
      "The session lasts until 2026-12-15 11:00 at the latest.",
    );
    expect(entry?.html).toContain(
      "If you did not expect this, contact help@example.com.",
    );
  });

  it("pl administrator: the administrator subject", async () => {
    const entry = await sendNotice("pl", { actor: "administrator" });

    expect(entry?.subject).toBe(
      "Administrator Twojej organizacji otworzył Twoje konto",
    );
    expect(entry?.html).toContain(
      "Administrator Twojej organizacji zalogował się na Twoje konto 2026-12-15 10:00 w organizacji Acme.",
    );
  });

  it("pl with a contact renders the contact sentence", async () => {
    const entry = await sendNotice("pl", {
      actor: "administrator",
      contact: "help@example.com",
    });

    expect(entry?.html).toContain(
      "Jeśli się tego nie spodziewałeś, skontaktuj się z help@example.com.",
    );
  });

  it("pl without a contact renders no contact sentence", async () => {
    const entry = await sendNotice("pl", { actor: "administrator" });

    expect(entry?.html).not.toContain("skontaktuj");
  });

  it("en without a contact renders no contact sentence", async () => {
    const entry = await sendNotice("en", { actor: "service-team" });

    expect(entry?.html).not.toContain("If you did not expect this");
  });
});

describe("the translator in templates", () => {
  it("a template that reads a missing key rejects with MailOptionsError naming the key and locale", async () => {
    const broken = mail.defineEmail({
      id: "auth.password-reset",
      props: z.object({}),
      subject: ({ t }) => t("missing"),
      render: () => <p>body</p>,
    });
    outbox();

    await expect(
      mail.sendEmail({
        template: broken,
        to: "ann@example.com",
        props: {},
        locale: "en",
      }),
    ).rejects.toMatchObject({
      name: "MailOptionsError",
      message: "Missing email message auth.emails.password-reset.missing (en)",
    });
    expect(capture?.sent).toHaveLength(0);
  });

  it("an overrideEmail replacement gets the original template's translator and stays sensitive", async () => {
    const replacement = mail.overrideEmail(emails.passwordResetEmail, {
      subject: ({ t }) => `${t("subject")}!`,
      render: ({ t }) => <p>{t("intro")}</p>,
    });
    registry.config = {
      modules: {
        auth: {
          emails: {
            "auth.password-reset": {
              replace: async () => ({ default: replacement }),
            },
          },
        },
      },
    };

    const entry = await sendReset("en");

    expect(entry?.subject).toBe("Reset your password!");
    expect(entry?.html).toContain(
      "We received a request to reset the password for your account.",
    );
    expect(entry?.sensitive).toBe(true);
  });

  it("an overrideEmail replacement also sees project overrides through t", async () => {
    await withOverrides({
      en: {
        auth: {
          emails: { "password-reset": { subject: "Reset your Acme password" } },
        },
      },
    });
    const replacement = mail.overrideEmail(emails.passwordResetEmail, {
      subject: ({ t }) => `${t("subject")}!`,
      render: () => <p>body</p>,
    });
    registry.config = {
      modules: {
        auth: {
          emails: {
            "auth.password-reset": {
              replace: async () => ({ default: replacement }),
            },
          },
        },
      },
    };

    const entry = await sendReset("en");

    expect(entry?.subject).toBe("Reset your Acme password!");
  });

  it("a project email with inline messages and no i18n keys uses its messages and still gets t", async () => {
    let translatorType = "";
    const report = mail.defineEmail({
      id: "reports.weekly",
      props: z.object({}),
      messages: { en: { subject: "Report" } },
      subject: ({ messages, t }) => {
        translatorType = typeof t;
        return messages.subject;
      },
      render: () => <p>body</p>,
    });
    const sent = outbox();

    const result = await mail.sendEmail({
      template: report,
      to: "ann@example.com",
      props: {},
      locale: "en",
    });

    expect(result.ok).toBe(true);
    expect(sent.sent[0]?.subject).toBe("Report");
    expect(translatorType).toBe("function");
  });

  it("the project email's t throws only when called, for its own messages path", async () => {
    const report = mail.defineEmail({
      id: "reports.weekly",
      props: z.object({}),
      messages: { en: { subject: "Report" } },
      subject: ({ t }) => t("subject"),
      render: () => <p>body</p>,
    });
    outbox();

    await expect(
      mail.sendEmail({
        template: report,
        to: "ann@example.com",
        props: {},
        locale: "en",
      }),
    ).rejects.toMatchObject({
      name: "MailOptionsError",
      message: "Missing email message reports.emails.weekly.subject (en)",
    });
  });
});

describe("invalid project message overrides", () => {
  const INVALID_OVERRIDES = { en: { auth: { "sign-in-titel": "x" } } };

  it("a project email with inline messages that never calls t is still sent", async () => {
    await withOverrides(INVALID_OVERRIDES);
    const report = mail.defineEmail({
      id: "reports.weekly",
      props: z.object({}),
      messages: { en: { subject: "Report" } },
      subject: ({ messages }) => messages.subject,
      render: ({ messages }) => <p>{messages.subject}</p>,
    });
    const sent = outbox();

    const result = await mail.sendEmail({
      template: report,
      to: "ann@example.com",
      props: {},
      locale: "en",
    });

    expect(result.ok).toBe(true);
    expect(sent.sent).toHaveLength(1);
    expect(sent.sent[0]?.subject).toBe("Report");
  });

  it("an email whose template calls t rejects with MessageOverrideError and sends nothing", async () => {
    await withOverrides(INVALID_OVERRIDES);
    outbox();

    const rejection = mail.sendEmail({
      template: emails.passwordResetEmail,
      to: "ann@example.com",
      props: { resetUrl: RESET_URL },
      locale: "en",
    });

    await expect(rejection).rejects.toMatchObject({
      name: "MessageOverrideError",
      message: expect.stringMatching(
        /^Invalid message overrides in src\/gato\.messages\.ts/,
      ),
    });
    expect(capture?.sent).toHaveLength(0);
  });

  it("a project email whose subject calls t rejects with MessageOverrideError, not a missing-key error", async () => {
    await withOverrides(INVALID_OVERRIDES);
    const report = mail.defineEmail({
      id: "reports.weekly",
      props: z.object({}),
      messages: { en: { subject: "Report" } },
      subject: ({ t }) => t("subject"),
      render: () => <p>body</p>,
    });
    outbox();

    await expect(
      mail.sendEmail({
        template: report,
        to: "ann@example.com",
        props: {},
        locale: "en",
      }),
    ).rejects.toMatchObject({ name: "MessageOverrideError" });
    expect(capture?.sent).toHaveLength(0);
  });
});
