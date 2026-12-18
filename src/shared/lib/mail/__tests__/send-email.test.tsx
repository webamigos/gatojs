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
  TARGET_ENV: "test" as string,
}));

vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info, error, warn, debug },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: { organization: { findFirst: async () => ({ name: "Org A" }) } },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
}));

type Mail = typeof import("@/shared/lib/mail");
type SendEmailModule = typeof import("@/shared/lib/mail/send-email");

let mail: Mail;
let isSensitive: SendEmailModule["isSensitive"];

const loggedText = () =>
  JSON.stringify([
    info.mock.calls,
    error.mock.calls,
    warn.mock.calls,
    debug.mock.calls,
  ]);

function templates() {
  const greeting = mail.defineEmail({
    id: "test.greeting",
    props: z.object({ name: z.string() }),
    subject: ({ locale, props }) =>
      locale === "pl" ? `Cześć ${props.name}` : `Hello ${props.name}`,
    render: ({ props }) => <p>Hello {props.name}</p>,
  });
  const withText = mail.defineEmail({
    id: "test.with-text",
    props: z.object({ name: z.string() }),
    subject: () => "Subject",
    render: ({ props }) => <p>Hello {props.name}</p>,
    text: ({ props }) => `Plain ${props.name}`,
  });
  const withSubject = mail.defineEmail({
    id: "test.with-subject",
    props: z.object({ subject: z.string() }),
    subject: ({ props }) => props.subject,
    render: () => <p>Body</p>,
  });
  const withLink = mail.defineEmail({
    id: "test.with-link",
    props: z.object({}),
    subject: () => "Reset",
    render: () => (
      <p>
        <a href="https://app.example.com/reset/abc">Reset</a>
      </p>
    ),
  });
  const broken = mail.defineEmail({
    id: "test.broken",
    props: z.object({}),
    subject: () => "Broken",
    render: () => {
      throw new Error("boom");
    },
  });
  return { greeting, withText, withSubject, withLink, broken };
}

let fixtures: ReturnType<typeof templates>;

const ann = { to: "ann@example.com", props: { name: "Ann" } };

describe("sendEmail", () => {
  beforeEach(async () => {
    envMock.MAIL_PROVIDER = undefined;
    envMock.SMTP_URL = undefined;
    envMock.SMTP_HOST = undefined;
    envMock.TARGET_ENV = "test";
    vi.resetModules();
    mail = await import("@/shared/lib/mail");
    ({ isSensitive } = await import("@/shared/lib/mail/send-email"));
    fixtures = templates();
  });

  describe("through SMTP", () => {
    beforeEach(() => {
      envMock.SMTP_URL = "smtp://127.0.0.1:1025";
      sendMail.mockResolvedValue({ messageId: "<smtp-1@example.com>" });
    });

    it("hands the rendered message to the transport and returns the message id", async () => {
      const result = await mail.sendEmail({
        template: fixtures.greeting,
        ...ann,
        locale: "en",
      });

      expect(sendMail).toHaveBeenCalledTimes(1);
      const message = sendMail.mock.calls[0]?.[0];
      expect(message.from).toEqual({
        name: "Gato Project",
        address: "noreply@example.com",
      });
      expect(message.to).toBe("ann@example.com");
      expect(message.subject).toBe("Hello Ann");
      expect(message.html).toContain("Hello Ann");
      expect(message.text).toContain("Hello Ann");
      expect(message.text).not.toContain("<");
      expect(message.headers).toEqual({ "Auto-Submitted": "auto-generated" });
      expect(result).toEqual({
        ok: true,
        queued: false,
        id: "<smtp-1@example.com>",
      });
    });

    it("sends no List-Unsubscribe and no Precedence header", async () => {
      await mail.sendEmail({ template: fixtures.greeting, ...ann });

      const headers = sendMail.mock.calls[0]?.[0].headers;
      expect(Object.keys(headers)).toEqual(["Auto-Submitted"]);
    });

    it("defaults the locale to pl", async () => {
      await mail.sendEmail({ template: fixtures.greeting, ...ann });

      expect(sendMail.mock.calls[0]?.[0].subject).toBe("Cześć Ann");
    });

    it("uses the en subject for locale en", async () => {
      await mail.sendEmail({
        template: fixtures.greeting,
        ...ann,
        locale: "en",
      });

      expect(sendMail.mock.calls[0]?.[0].subject).toBe("Hello Ann");
    });

    it("rejects an unknown locale with MailOptionsError and sends nothing", async () => {
      await expect(
        mail.sendEmail({
          template: fixtures.greeting,
          ...ann,
          locale: "de" as never,
        }),
      ).rejects.toBeInstanceOf(mail.MailOptionsError);

      expect(sendMail).not.toHaveBeenCalled();
    });

    it("returns provider-failed and logs the masked address when the transport rejects", async () => {
      sendMail.mockRejectedValue(new Error("ECONNREFUSED"));

      const result = await mail.sendEmail({
        template: fixtures.greeting,
        ...ann,
      });

      expect(result).toEqual({ ok: false, code: "mail.provider-failed" });
      expect(error).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ toMasked: "an*@example.com" }),
      );
      expect(loggedText()).not.toContain("ann@example.com");
    });

    it("uses a text template verbatim for the plain-text part", async () => {
      await mail.sendEmail({ template: fixtures.withText, ...ann });

      expect(sendMail.mock.calls[0]?.[0].text).toBe("Plain Ann");
    });

    it("sends a raw message with exactly the given subject, html and text", async () => {
      await mail.sendEmail({
        to: "ann@example.com",
        subject: "Plain",
        trustedHtml: "<p>Hi</p>",
        text: "Hi there",
      });

      const message = sendMail.mock.calls[0]?.[0];
      expect(message.subject).toBe("Plain");
      expect(message.html).toBe("<p>Hi</p>");
      expect(message.text).toBe("Hi there");
    });

    it("derives the plain-text part of a raw message from its html", async () => {
      await mail.sendEmail({
        to: "ann@example.com",
        subject: "Plain",
        trustedHtml: "<p>Hi</p>",
      });

      expect(sendMail.mock.calls[0]?.[0].text).toBe("Hi");
    });

    it("rejects with the template error when render throws and sends nothing", async () => {
      await expect(
        mail.sendEmail({
          template: fixtures.broken,
          to: "ann@example.com",
          props: {},
        }),
      ).rejects.toThrow("boom");

      expect(sendMail).not.toHaveBeenCalled();
    });

    it("rejects invalid props with MailPropsError and sends nothing", async () => {
      const failure = await mail
        .sendEmail({
          template: fixtures.greeting,
          to: "ann@example.com",
          props: { name: 5 } as never,
        })
        .then(
          () => null,
          (thrown: unknown) => thrown,
        );

      expect(failure).toBeInstanceOf(mail.MailPropsError);
      expect((failure as { code: string }).code).toBe("mail.invalid-props");
      expect((failure as Error).name).toBe("MailPropsError");
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("keeps the received prop value out of the MailPropsError message", async () => {
      const strict = mail.defineEmail({
        id: "test.strict",
        props: z.object({
          count: z.number(),
          kind: z.enum(["a", "b"]),
          note: z.string().refine(() => false, { message: "bad SECRET-789" }),
        }),
        subject: () => "Strict",
        render: () => <p>Body</p>,
      });

      const failure = await mail
        .sendEmail({
          template: strict,
          to: "ann@example.com",
          props: {
            count: "SECRET-123",
            kind: "SECRET-456",
            note: "x",
          } as never,
        })
        .then(
          () => null,
          (thrown: unknown) => thrown,
        );

      const message = (failure as Error).message;
      expect(failure).toBeInstanceOf(mail.MailPropsError);
      expect(message).toContain("test.strict");
      expect(message).toContain("count");
      expect(message).toContain("invalid_type");
      expect(message).toContain("kind");
      expect(message).toContain("invalid_value");
      expect(message).not.toContain("SECRET-123");
      expect(message).not.toContain("SECRET-456");
      expect(message).toContain("note");
      expect(message).toContain("custom");
      expect(message).not.toContain("SECRET-789");
    });

    it("refuses the legacy html field of a raw message with MailOptionsError and sends nothing", async () => {
      const legacy = {
        to: "ann@example.com",
        subject: "Plain",
        html: "<p>Hi</p>",
      };

      // @ts-expect-error html was renamed to trustedHtml
      const outcome = mail.sendEmail(legacy);

      await expect(outcome).rejects.toBeInstanceOf(mail.MailOptionsError);
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("refuses the legacy html field even when trustedHtml is also given", async () => {
      const both = {
        to: "ann@example.com",
        subject: "Plain",
        trustedHtml: "<p>Hi</p>",
        html: "<p>Other</p>",
      };

      // @ts-expect-error html was renamed to trustedHtml
      const outcome = mail.sendEmail(both);

      await expect(outcome).rejects.toBeInstanceOf(mail.MailOptionsError);
      expect(sendMail).not.toHaveBeenCalled();
    });

    it.each([
      [
        "Mailbox JAN.Kowalski@Example.com unavailable",
        "Mailbox ja**********@example.com unavailable",
      ],
      ["mailbox jan.kowalski unavailable", "mailbox *** unavailable"],
      [
        "JAN.KOWALSKI twice jan.kowalski@example.com",
        "*** twice ja**********@example.com",
      ],
    ])(
      "redacts the recipient and its local part from the logged provider error %j",
      async (providerMessage, logged) => {
        sendMail.mockRejectedValue(new Error(providerMessage));

        await mail.sendEmail({
          to: "jan.kowalski@example.com",
          subject: "Plain",
          trustedHtml: "<p>Hi</p>",
        });

        expect(error).toHaveBeenCalledTimes(1);
        expect(error.mock.calls[0]?.[1].err).toBe(logged);
        expect(loggedText().toLowerCase()).not.toContain("jan.kowalski");
      },
    );

    it("logs the masked recipient in the provider error of a one-letter local part", async () => {
      sendMail.mockRejectedValue(new Error("bounce to a@b.co"));

      await mail.sendEmail({
        template: fixtures.greeting,
        to: "a@b.co",
        props: { name: "A" },
      });

      expect(error.mock.calls[0]?.[1].err).toBe("bounce to *@b.co");
    });

    it("logs the template id with the failure of a template message", async () => {
      sendMail.mockRejectedValue(new Error("ECONNREFUSED"));

      await mail.sendEmail({ template: fixtures.greeting, ...ann });

      expect(error.mock.calls[0]?.[1]).toEqual({
        toMasked: "an*@example.com",
        templateId: "test.greeting",
        err: "ECONNREFUSED",
      });
    });

    it("adds the organization id to the failure line when the mail has one", async () => {
      sendMail.mockRejectedValue(new Error("ECONNREFUSED"));

      await mail.sendEmail({
        template: fixtures.greeting,
        ...ann,
        organizationId: "org-a",
      });

      expect(error.mock.calls[0]).toEqual([
        "[MAIL] Failed to send email",
        {
          toMasked: "an*@example.com",
          templateId: "test.greeting",
          organizationId: "org-a",
          err: "ECONNREFUSED",
        },
      ]);
    });

    it("leaves the organization id out of the failure line when the mail has none", async () => {
      sendMail.mockRejectedValue(new Error("ECONNREFUSED"));

      await mail.sendEmail({ template: fixtures.greeting, ...ann });

      expect(error.mock.calls[0]?.[1]).not.toHaveProperty("organizationId");
    });

    it("logs exactly the masked recipient and the error with the failure of a raw message", async () => {
      sendMail.mockRejectedValue(new Error("ECONNREFUSED"));

      await mail.sendEmail({
        to: "ann@example.com",
        subject: "Plain",
        trustedHtml: "<p>Hi</p>",
      });

      const fields = error.mock.calls[0]?.[1];
      expect(Object.keys(fields).sort()).toEqual(["err", "toMasked"]);
      expect(fields).toEqual({
        toMasked: "an*@example.com",
        err: "ECONNREFUSED",
      });
    });

    it.each([
      ["a CRLF-injected Bcc", "ann@example.com\r\nBcc: evil@example.com"],
      ["a bare LF", "ann@example.com\nBcc: evil@example.com"],
      ["no at sign", "not-an-address"],
      ["an empty string", ""],
      ["two addresses", "a@example.com, b@example.com"],
      ["a display name", "Ann <ann@example.com>"],
    ])("refuses a recipient with %s", async (_label, to) => {
      const result = await mail.sendEmail({
        template: fixtures.greeting,
        to,
        props: { name: "Ann" },
      });

      expect(result).toEqual({ ok: false, code: "mail.invalid-recipient" });
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("refuses an invalid recipient of a raw message", async () => {
      const result = await mail.sendEmail({
        to: "ann@example.com\r\nBcc: evil@example.com",
        subject: "Plain",
        trustedHtml: "<p>Hi</p>",
      });

      expect(result).toEqual({ ok: false, code: "mail.invalid-recipient" });
      expect(sendMail).not.toHaveBeenCalled();
    });

    it.each([
      ["a CRLF-injected Bcc", "Hi\r\nBcc: x@example.com"],
      ["a bare LF", "Hi\nthere"],
      ["a bare CR", "Hi\rthere"],
      ["an empty subject", ""],
    ])("refuses a subject with %s", async (_label, subject) => {
      const result = await mail.sendEmail({
        template: fixtures.withSubject,
        to: "ann@example.com",
        props: { subject },
      });

      expect(result).toEqual({ ok: false, code: "mail.invalid-header" });
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("refuses an invalid subject of a raw message", async () => {
      const result = await mail.sendEmail({
        to: "ann@example.com",
        subject: "Hi\r\nBcc: x@example.com",
        trustedHtml: "<p>Hi</p>",
      });

      expect(result).toEqual({ ok: false, code: "mail.invalid-header" });
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("sends a one-character subject", async () => {
      const result = await mail.sendEmail({
        template: fixtures.withSubject,
        to: "ann@example.com",
        props: { subject: "x" },
      });

      expect(result).toEqual({
        ok: true,
        queued: false,
        id: "<smtp-1@example.com>",
      });
      expect(sendMail.mock.calls[0]?.[0].subject).toBe("x");
    });

    it("throws MailOptionsError for a malformed attachment", async () => {
      const thrown = await mail
        .sendEmail({
          template: fixtures.greeting,
          ...ann,
          attachments: [{ filename: "a.pdf" }],
        } as never)
        .then(
          () => undefined,
          (error: unknown) => error,
        );

      expect(thrown).toBeInstanceOf(mail.MailOptionsError);
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("sends when attachments is an empty array", async () => {
      const result = await mail.sendEmail({
        template: fixtures.greeting,
        ...ann,
        attachments: [],
      } as never);

      expect(result).toMatchObject({ ok: true });
      expect(sendMail).toHaveBeenCalledTimes(1);
    });
  });

  describe("through a transport set with useMailTransport", () => {
    const transportSend = vi.fn();
    let restoreTransport: () => void;

    beforeEach(async () => {
      envMock.SMTP_URL = "smtp://127.0.0.1:1025";
      transportSend.mockReset();
      transportSend.mockResolvedValue({ id: "rec-1" });
      const testing = await import("@/shared/lib/mail/testing");
      restoreTransport = testing.useMailTransport({
        id: "rec",
        send: transportSend,
      }).restore;
    });

    afterEach(() => {
      restoreTransport();
    });

    it("sends rendered html and text with the auto-submitted header and no react element", async () => {
      const result = await mail.sendEmail({
        template: fixtures.greeting,
        ...ann,
        locale: "en",
      });

      expect(transportSend).toHaveBeenCalledTimes(1);
      const message = transportSend.mock.calls[0]?.[0];
      expect(message.from).toEqual({
        name: "Gato Project",
        address: "noreply@example.com",
      });
      expect(message.to).toBe("ann@example.com");
      expect(message.subject).toBe("Hello Ann");
      expect(message.html).toContain("Hello Ann");
      expect(message.text).toContain("Hello Ann");
      expect(message.text).not.toContain("<");
      expect(message).not.toHaveProperty("react");
      expect(message.headers).toEqual({ "Auto-Submitted": "auto-generated" });
      expect(result).toEqual({ ok: true, queued: false, id: "rec-1" });
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("passes the template id to the transport context", async () => {
      await mail.sendEmail({ template: fixtures.greeting, ...ann });

      expect(transportSend.mock.calls[0]?.[1]).toMatchObject({
        templateId: "test.greeting",
        delivery: "direct",
        attempt: 1,
      });
    });

    it("sends no List-Unsubscribe and no Precedence header", async () => {
      await mail.sendEmail({ template: fixtures.greeting, ...ann });

      expect(Object.keys(transportSend.mock.calls[0]?.[0].headers)).toEqual([
        "Auto-Submitted",
      ]);
    });

    it("returns provider-failed and logs only the masked address when the transport throws", async () => {
      transportSend.mockRejectedValue(new Error("rate limited"));

      const result = await mail.sendEmail({
        template: fixtures.greeting,
        ...ann,
      });

      expect(result).toEqual({ ok: false, code: "mail.provider-failed" });
      expect(error).toHaveBeenCalledWith(
        "[MAIL] Failed to send email",
        expect.objectContaining({
          toMasked: "an*@example.com",
          err: "rate limited",
        }),
      );
      expect(loggedText()).not.toContain("ann@example.com");
    });

    it("resolves a null id when the transport reports none", async () => {
      transportSend.mockResolvedValue({ id: null });

      await expect(
        mail.sendEmail({ template: fixtures.greeting, ...ann }),
      ).resolves.toEqual({ ok: true, queued: false, id: null });
    });
  });

  describe("through the console provider", () => {
    const consoleLine = "[MAIL] mail provider is console, email not sent";

    it("sends nothing and logs the masked address, subject and template id", async () => {
      const result = await mail.sendEmail({
        template: fixtures.greeting,
        ...ann,
        locale: "en",
      });

      expect(sendMail).not.toHaveBeenCalled();
      expect(result).toEqual({ ok: true, queued: false, id: null });
      expect(info).toHaveBeenCalledWith(consoleLine, {
        toMasked: "an*@example.com",
        subject: "Hello Ann",
        templateId: "test.greeting",
      });
      expect(loggedText()).not.toContain("ann@example.com");
    });

    it("omits the subject in TARGET_ENV=production", async () => {
      envMock.TARGET_ENV = "production";

      await mail.sendEmail({
        template: fixtures.greeting,
        ...ann,
        locale: "en",
      });

      expect(info).toHaveBeenCalledWith(consoleLine, {
        toMasked: "an*@example.com",
        templateId: "test.greeting",
      });
      expect(info.mock.calls[0]?.[1]).not.toHaveProperty("subject");
      expect(loggedText()).not.toContain("Hello Ann");
    });

    it("keeps the subject in TARGET_ENV=staging", async () => {
      envMock.TARGET_ENV = "staging";

      await mail.sendEmail({
        template: fixtures.greeting,
        ...ann,
        locale: "en",
      });

      expect(info).toHaveBeenCalledWith(consoleLine, {
        toMasked: "an*@example.com",
        subject: "Hello Ann",
        templateId: "test.greeting",
      });
    });

    it("omits the template id for a raw message", async () => {
      await mail.sendEmail({
        to: "ann@example.com",
        subject: "Plain",
        trustedHtml: "<p>Hi</p>",
      });

      const fields = info.mock.calls[0]?.[1];
      expect(fields).toEqual({ toMasked: "an*@example.com", subject: "Plain" });
      expect(fields).not.toHaveProperty("templateId");
    });

    it("logs the first link of the body in TARGET_ENV=local", async () => {
      envMock.TARGET_ENV = "local";

      await mail.sendEmail({
        template: fixtures.withLink,
        to: "ann@example.com",
        props: {},
      });

      expect(info).toHaveBeenCalledWith(consoleLine, {
        toMasked: "an*@example.com",
        subject: "Reset",
        templateId: "test.with-link",
        firstLink: "https://app.example.com/reset/abc",
      });
    });

    it("logs no firstLink key in TARGET_ENV=local when the body has no link", async () => {
      envMock.TARGET_ENV = "local";

      await mail.sendEmail({
        to: "ann@example.com",
        subject: "Plain",
        trustedHtml: "<p>Hi</p>",
      });

      const fields = info.mock.calls[0]?.[1];
      expect(Object.keys(fields).sort()).toEqual(["subject", "toMasked"]);
      expect(fields).not.toHaveProperty("firstLink");
    });

    it.each([
      ["production with an explicit console provider", "production", "console"],
      ["staging", "staging", undefined],
      ["e2e", "e2e", undefined],
    ] as const)(
      "does not log the first link in %s",
      async (_label, targetEnv, provider) => {
        envMock.TARGET_ENV = targetEnv;
        envMock.MAIL_PROVIDER = provider;

        await mail.sendEmail({
          template: fixtures.withLink,
          to: "ann@example.com",
          props: {},
        });

        const fields = info.mock.calls[0]?.[1];
        expect(fields).not.toHaveProperty("firstLink");
        expect(loggedText()).not.toContain("app.example.com/reset/abc");
      },
    );
  });

  describe("isSensitive", () => {
    it("is false without a template and without the call flag", () => {
      expect(isSensitive(undefined, {})).toBe(false);
    });

    it("is true without a template when the call is sensitive", () => {
      expect(isSensitive(undefined, { sensitive: true })).toBe(true);
    });

    it.each([
      [{ sensitive: true }, { sensitive: false }, true],
      [{ sensitive: false }, { sensitive: true }, true],
      [{ sensitive: true }, {}, true],
      [{ sensitive: false }, {}, false],
      [{}, {}, false],
    ])("template %j with call %j is %s", (template, input, expected) => {
      expect(isSensitive(template as never, input as never)).toBe(expected);
    });
  });
});
