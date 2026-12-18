// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
  TARGET_ENV: "test" as string,
}));

vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info, error, warn, debug },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme App", slug: "acme-app" },
}));
vi.mock("@/gato.config", () => ({ default: {} }));

type Mail = typeof import("@/shared/lib/mail");
type Emails = typeof import("@/shared/lib/mail/emails");
type Testing = typeof import("@/shared/lib/mail/testing");

let mail: Mail;
let emails: Emails;
let testing: Testing;
let capture: ReturnType<Testing["captureMail"]> | null;

const RESET_URL =
  "https://app.example.com/reset-password/tok123?callbackURL=%2F";
const WELCOME_URL =
  "https://app.example.com/api/auth/reset-password/tokWelcome?callbackURL=%2Fset-password";
const ACCEPT_URL = "https://app.example.com/accept-invitation/inv_1";

const flat = (value: string) => value.replace(/\s+/g, " ");

function startCapture(options?: Parameters<Testing["captureMail"]>[0]) {
  capture = testing.captureMail(options);
  return capture;
}

async function sendReset(locale?: "pl" | "en") {
  const outbox = startCapture();
  const result = await mail.sendEmail({
    template: emails.passwordResetEmail,
    to: "ann@example.com",
    props: { resetUrl: RESET_URL },
    ...(locale ? { locale } : {}),
  });
  return { result, entry: outbox.sent[0] };
}

async function sendWelcome(locale: "pl" | "en", name?: string) {
  const outbox = startCapture();
  const result = await mail.sendEmail({
    template: emails.welcomeSetPasswordEmail,
    to: "new@example.com",
    props: { ...(name ? { name } : {}), resetUrl: WELCOME_URL },
    locale,
  });
  return { result, entry: outbox.sent[0] };
}

async function sendInvitation(
  locale: "pl" | "en",
  props: { organizationName?: string; inviterName?: string } = {},
) {
  const outbox = startCapture();
  const result = await mail.sendEmail({
    template: emails.organizationInvitationEmail,
    to: "bob@example.com",
    props: { organizationName: "Acme", acceptUrl: ACCEPT_URL, ...props },
    locale,
  });
  return { result, entry: outbox.sent[0] };
}

describe("core emails", () => {
  beforeEach(async () => {
    envMock.MAIL_PROVIDER = undefined;
    envMock.SMTP_URL = "smtp://127.0.0.1:1025";
    envMock.SMTP_HOST = undefined;
    envMock.TARGET_ENV = "test";
    sendMail.mockReset();
    info.mockReset();
    error.mockReset();
    capture = null;
    vi.resetModules();
    mail = await import("@/shared/lib/mail");
    emails = await import("@/shared/lib/mail/emails");
    testing = await import("@/shared/lib/mail/testing");
  });

  afterEach(() => {
    capture?.restore();
  });

  describe("auth.password-reset", () => {
    it("en: subject, recipient, direct and sensitive delivery, the link in html and text, lang en", async () => {
      const { result, entry } = await sendReset("en");

      expect(result).toEqual({ ok: true, queued: false, id: null });
      expect(entry).toMatchObject({
        templateId: "auth.password-reset",
        to: "ann@example.com",
        locale: "en",
        subject: "Reset your password",
        delivery: "direct",
        sensitive: true,
        props: { resetUrl: RESET_URL },
        error: null,
      });
      expect(entry?.html).toContain(`href="${RESET_URL}"`);
      expect(entry?.html).toContain('lang="en"');
      expect(entry?.text).toContain(RESET_URL);
      expect(entry?.text).not.toContain("<");
    });

    it("en: body, button and footer texts", async () => {
      const { entry } = await sendReset("en");

      const text = flat(entry?.text ?? "");
      expect(text).toContain(
        "We received a request to reset the password for your account.",
      );
      expect(text).toContain("Click the button below to set a new password:");
      expect(text).toContain("Reset password");
      expect(text).toContain(
        "If you did not ask for a password reset, ignore this message. The link expires in 48 hours.",
      );
      expect(entry?.html).not.toContain("Otrzymaliśmy");
    });

    it("pl: subject, body, button and footer texts, lang pl", async () => {
      const { entry } = await sendReset("pl");

      expect(entry?.subject).toBe("Zresetuj hasło");
      expect(entry?.locale).toBe("pl");
      expect(entry?.html).toContain('lang="pl"');
      expect(entry?.html).toContain(`href="${RESET_URL}"`);
      expect(entry?.html).toContain(
        "Otrzymaliśmy prośbę o zresetowanie hasła do Twojego konta.",
      );
      const text = flat(entry?.text ?? "");
      expect(text).toContain(
        "Otrzymaliśmy prośbę o zresetowanie hasła do Twojego konta.",
      );
      expect(text).toContain(
        "Kliknij poniższy przycisk, aby ustawić nowe hasło:",
      );
      expect(text).toContain(
        "Jeśli nie prosiłeś o reset hasła, zignoruj tę wiadomość. Link wygaśnie za 48 godzin.",
      );
      expect(text).toContain(RESET_URL);
    });

    it("without a locale the mail is pl", async () => {
      const { entry } = await sendReset();

      expect(entry?.locale).toBe("pl");
      expect(entry?.subject).toBe("Zresetuj hasło");
    });

    it.each(["not a url", "", "/relative/path"])(
      "props resetUrl %j rejects with MailPropsError and sends nothing",
      async (resetUrl) => {
        const outbox = startCapture();

        await expect(
          mail.sendEmail({
            template: emails.passwordResetEmail,
            to: "ann@example.com",
            props: { resetUrl },
            locale: "en",
          }),
        ).rejects.toMatchObject({
          name: "MailPropsError",
          code: "mail.invalid-props",
        });

        expect(outbox.sent).toEqual([]);
      },
    );

    it("props without resetUrl reject with MailPropsError", async () => {
      startCapture();

      await expect(
        mail.sendEmail({
          template: emails.passwordResetEmail,
          to: "ann@example.com",
          props: {} as { resetUrl: string },
          locale: "en",
        }),
      ).rejects.toMatchObject({ name: "MailPropsError" });
    });

    it("a call cannot lower sensitivity", async () => {
      const outbox = startCapture();

      await mail.sendEmail({
        template: emails.passwordResetEmail,
        to: "ann@example.com",
        props: { resetUrl: RESET_URL },
        locale: "en",
        sensitive: false,
      });

      expect(outbox.sent[0]?.sensitive).toBe(true);
    });
  });

  describe("users.welcome", () => {
    it("en with a name: subject, greeting, body, button, footer, link and sensitivity", async () => {
      const { result, entry } = await sendWelcome("en", "Eve");

      expect(result).toEqual({ ok: true, queued: false, id: null });
      expect(entry).toMatchObject({
        templateId: "users.welcome",
        to: "new@example.com",
        locale: "en",
        subject: "Welcome to Acme App",
        delivery: "direct",
        sensitive: true,
      });
      const text = flat(entry?.text ?? "");
      expect(text).toContain("Hi Eve,");
      expect(text).toContain(
        "An account has been created for you in Acme App. To finish setting it up, set your password:",
      );
      expect(text).toContain("Set password");
      expect(text).toContain(
        "If you did not expect this message, ignore it. The link is valid for 48 hours.",
      );
      expect(text).toContain(WELCOME_URL);
      expect(entry?.html).toContain(`href="${WELCOME_URL}"`);
      expect(entry?.html).toContain('lang="en"');
    });

    it("en without a name: greeting Hi, and no placeholder leaks", async () => {
      const { entry } = await sendWelcome("en");

      const text = flat(entry?.text ?? "");
      expect(text).toContain("Hi,");
      expect(text).not.toContain("undefined");
      expect(text).not.toContain("Hi Eve");
    });

    it("pl with a name: subject, greeting, body, button and footer texts", async () => {
      const { entry } = await sendWelcome("pl", "Eve");

      expect(entry?.subject).toBe("Witamy w Acme App");
      expect(entry?.html).toContain('lang="pl"');
      const text = flat(entry?.text ?? "");
      expect(text).toContain("Cześć Eve,");
      expect(text).toContain(
        "Utworzono dla Ciebie konto w Acme App. Aby dokończyć zakładanie konta, ustaw swoje hasło:",
      );
      expect(text).toContain("Ustaw hasło");
      expect(text).toContain(
        "Jeśli nie spodziewałeś się tej wiadomości, zignoruj ją. Link jest ważny przez 48 godzin.",
      );
      expect(text).toContain(WELCOME_URL);
    });

    it("pl without a name: greeting Cześć,", async () => {
      const { entry } = await sendWelcome("pl");

      const text = flat(entry?.text ?? "");
      expect(text).toContain("Cześć,");
      expect(text).not.toContain("undefined");
    });

    it("a name is escaped in html", async () => {
      const { entry } = await sendWelcome("en", "<script>alert(1)</script>");

      expect(entry?.html).not.toContain("<script>");
    });

    it("props resetUrl that is not a url reject with MailPropsError", async () => {
      startCapture();

      await expect(
        mail.sendEmail({
          template: emails.welcomeSetPasswordEmail,
          to: "new@example.com",
          props: { resetUrl: "not a url" },
          locale: "en",
        }),
      ).rejects.toMatchObject({ name: "MailPropsError" });
    });
  });

  describe("organizations.invitation", () => {
    it("en with an inviter: subject, greeting, body, button, footer, link and sensitivity", async () => {
      const { result, entry } = await sendInvitation("en", {
        inviterName: "Ann",
      });

      expect(result).toEqual({ ok: true, queued: false, id: null });
      expect(entry).toMatchObject({
        templateId: "organizations.invitation",
        to: "bob@example.com",
        locale: "en",
        subject: "Invitation to Acme",
        delivery: "direct",
        sensitive: true,
      });
      const text = flat(entry?.text ?? "");
      expect(text).toContain("Hi,");
      expect(text).toContain("Ann invites you to the organization Acme.");
      expect(text).toContain("Accept invitation");
      expect(text).toContain("If you did not expect this message, ignore it.");
      expect(text).toContain(ACCEPT_URL);
      expect(entry?.html).toContain(`href="${ACCEPT_URL}"`);
      expect(entry?.html).toContain('lang="en"');
    });

    it("en without an inviter", async () => {
      const { entry } = await sendInvitation("en");

      expect(flat(entry?.text ?? "")).toContain(
        "You have been invited to the organization Acme.",
      );
      expect(entry?.text).not.toContain("invites you");
      expect(entry?.text).not.toContain("undefined");
    });

    it("pl with an inviter", async () => {
      const { entry } = await sendInvitation("pl", { inviterName: "Ann" });

      expect(entry?.subject).toBe("Zaproszenie do Acme");
      expect(entry?.html).toContain('lang="pl"');
      const text = flat(entry?.text ?? "");
      expect(text).toContain("Cześć,");
      expect(text).toContain("Ann zaprasza Cię do organizacji Acme.");
      expect(text).toContain("Przyjmij zaproszenie");
      expect(text).toContain(
        "Jeśli nie spodziewałeś się tej wiadomości, zignoruj ją.",
      );
      expect(text).toContain(ACCEPT_URL);
    });

    it("pl without an inviter", async () => {
      const { entry } = await sendInvitation("pl");

      expect(flat(entry?.text ?? "")).toContain(
        "Zaproszono Cię do organizacji Acme.",
      );
      expect(entry?.text).not.toContain("zaprasza");
    });

    it("an organization name is escaped in html and kept verbatim in the subject", async () => {
      const { entry } = await sendInvitation("en", {
        organizationName: "Acme & <Sons>",
      });

      expect(entry?.subject).toBe("Invitation to Acme & <Sons>");
      expect(entry?.html).not.toContain("<Sons>");
      expect(entry?.html).toContain("Acme &amp; &lt;Sons&gt;");
    });

    it.each([
      ["a CRLF", "Acme\r\nBcc: x@y.z", "Invitation to Acme Bcc: x@y.z"],
      ["a bare LF", "Acme\nBcc: x@y.z", "Invitation to Acme Bcc: x@y.z"],
      ["a bare CR", "Acme\rBcc: x@y.z", "Invitation to Acme Bcc: x@y.z"],
    ])(
      "an organization name with %s is sent with the line break collapsed to one space in the subject",
      async (_label, organizationName, expectedSubject) => {
        const outbox = startCapture();

        const result = await mail.sendEmail({
          template: emails.organizationInvitationEmail,
          to: "bob@example.com",
          props: { organizationName, acceptUrl: ACCEPT_URL },
          locale: "en",
        });

        expect(result).toMatchObject({ ok: true });
        expect(outbox.sent).toHaveLength(1);
        expect(outbox.sent[0]?.subject).toBe(expectedSubject);
        expect(outbox.sent[0]?.subject).not.toMatch(/[\r\n]/);
        expect(outbox.sent[0]?.to).toBe("bob@example.com");
      },
    );

    it("props acceptUrl that is not a url reject with MailPropsError", async () => {
      startCapture();

      await expect(
        mail.sendEmail({
          template: emails.organizationInvitationEmail,
          to: "bob@example.com",
          props: { organizationName: "Acme", acceptUrl: "nope" },
          locale: "en",
        }),
      ).rejects.toMatchObject({ name: "MailPropsError" });
    });

    test.prop([fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9 &<>"'.-]{0,30}$/)], {
      numRuns: 15,
    })(
      "the subject of any single-line organization name is Invitation to plus the name in en",
      async (organizationName) => {
        const { entry } = await sendInvitation("en", { organizationName });

        expect(entry?.subject).toBe(`Invitation to ${organizationName}`);
        capture?.restore();
      },
    );
  });

  describe("core emails through a real provider path", () => {
    it("the three mails reach SMTP directly with the table subjects", async () => {
      sendMail.mockResolvedValue({ messageId: "m-1" });

      await mail.sendEmail({
        template: emails.passwordResetEmail,
        to: "ann@example.com",
        props: { resetUrl: RESET_URL },
        locale: "en",
      });
      await mail.sendEmail({
        template: emails.welcomeSetPasswordEmail,
        to: "new@example.com",
        props: { name: "Eve", resetUrl: WELCOME_URL },
        locale: "pl",
      });
      await mail.sendEmail({
        template: emails.organizationInvitationEmail,
        to: "bob@example.com",
        props: { organizationName: "Acme", acceptUrl: ACCEPT_URL },
        locale: "pl",
      });

      expect(
        sendMail.mock.calls.map(([message]) => [message.to, message.subject]),
      ).toEqual([
        ["ann@example.com", "Reset your password"],
        ["new@example.com", "Witamy w Acme App"],
        ["bob@example.com", "Zaproszenie do Acme"],
      ]);
      expect(sendMail.mock.calls[0]?.[0].html).toContain(`href="${RESET_URL}"`);
      expect(sendMail.mock.calls[0]?.[0].text).toContain(RESET_URL);
    });

    it.each([
      ["console in production", "production", "console"],
      ["console in staging", "staging", undefined],
    ] as const)(
      "%s: no logger call carries the secret link or the address",
      async (_label, targetEnv, provider) => {
        envMock.SMTP_URL = undefined;
        envMock.MAIL_PROVIDER = provider ?? "console";
        envMock.TARGET_ENV = targetEnv;

        await mail.sendEmail({
          template: emails.passwordResetEmail,
          to: "ann@example.com",
          props: { resetUrl: RESET_URL },
          locale: "en",
        });

        const logged = JSON.stringify([
          ...info.mock.calls,
          ...error.mock.calls,
          ...warn.mock.calls,
          ...debug.mock.calls,
        ]);
        expect(logged).not.toContain("tok123");
        expect(logged).not.toContain("ann@example.com");
      },
    );

    it("a provider failure logs neither the secret link nor the address", async () => {
      sendMail.mockRejectedValue(new Error("ECONNREFUSED"));

      const result = await mail.sendEmail({
        template: emails.welcomeSetPasswordEmail,
        to: "new@example.com",
        props: { name: "Eve", resetUrl: WELCOME_URL },
        locale: "en",
      });

      expect(result).toEqual({ ok: false, code: "mail.provider-failed" });
      const logged = JSON.stringify([
        ...info.mock.calls,
        ...error.mock.calls,
        ...warn.mock.calls,
      ]);
      expect(logged).not.toContain("tokWelcome");
      expect(logged).not.toContain("new@example.com");
    });
  });
});
