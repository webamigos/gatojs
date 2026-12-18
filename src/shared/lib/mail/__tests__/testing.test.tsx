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
type Testing = typeof import("@/shared/lib/mail/testing");

let mail: Mail;
let testing: Testing;
let active: ReturnType<Testing["captureMail"]> | null;

const CONSOLE_LINE = "[MAIL] mail provider is console, email not sent";

function templates() {
  const greeting = mail.defineEmail({
    id: "test.greeting",
    props: z.object({ name: z.string() }),
    subject: ({ props }) => `Hello ${props.name}`,
    render: ({ props }) => <p>Hello {props.name}</p>,
  });
  const secret = mail.defineEmail({
    id: "test.secret",
    props: z.object({}),
    subject: () => "Secret",
    render: () => <p>Secret link</p>,
    sensitive: true,
  });
  return { greeting, secret };
}

let fixtures: ReturnType<typeof templates>;

const capture = (options?: Parameters<Testing["captureMail"]>[0]) => {
  active = testing.captureMail(options);
  return active;
};

const sendGreeting = (name: string, to = "ann@example.com") =>
  mail.sendEmail({
    template: fixtures.greeting,
    to,
    props: { name },
    locale: "en",
  });

describe("captureMail", () => {
  beforeEach(async () => {
    envMock.MAIL_PROVIDER = undefined;
    envMock.SMTP_URL = "smtp://127.0.0.1:1025";
    envMock.SMTP_HOST = undefined;
    envMock.TARGET_ENV = "test";
    sendMail.mockReset();
    info.mockReset();
    active = null;
    vi.resetModules();
    mail = await import("@/shared/lib/mail");
    testing = await import("@/shared/lib/mail/testing");
    fixtures = templates();
  });

  afterEach(() => {
    active?.restore();
  });

  it("records a template send with every field and returns success without touching a provider", async () => {
    const outbox = capture();

    const result = await sendGreeting("Ann");

    expect(result).toEqual({ ok: true, queued: false, id: null });
    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0]).toMatchObject({
      templateId: "test.greeting",
      props: { name: "Ann" },
      locale: "en",
      to: "ann@example.com",
      subject: "Hello Ann",
      delivery: "direct",
      sensitive: false,
      organizationId: null,
      replyTo: null,
      error: null,
    });
    expect(outbox.sent[0].html).toContain("Hello Ann");
    expect(outbox.sent[0].text).toContain("Hello Ann");
    expect(sendMail).not.toHaveBeenCalled();
    expect(createTransport).not.toHaveBeenCalled();
  });

  it("does not reach a transport set with useMailTransport while capturing", async () => {
    const transportSend = vi.fn();
    const transport = testing.useMailTransport({
      id: "rec",
      send: transportSend,
    });
    const outbox = capture();

    try {
      const result = await sendGreeting("Ann");

      expect(result).toEqual({ ok: true, queued: false, id: null });
      expect(outbox.sent).toHaveLength(1);
      expect(transportSend).not.toHaveBeenCalled();
    } finally {
      transport.restore();
    }
  });

  it("keeps sends in the order they were made", async () => {
    const outbox = capture();

    await sendGreeting("Ann");
    await sendGreeting("Bob", "bob@example.com");

    expect(outbox.sent).toHaveLength(2);
    expect(outbox.sent[0].subject).toBe("Hello Ann");
    expect(outbox.sent[0].to).toBe("ann@example.com");
    expect(outbox.sent[1].subject).toBe("Hello Bob");
    expect(outbox.sent[1].to).toBe("bob@example.com");
  });

  it("empties sent on clear and records later sends again", async () => {
    const outbox = capture();
    await sendGreeting("Ann");

    outbox.clear();

    expect(outbox.sent).toEqual([]);
    await sendGreeting("Bob", "bob@example.com");
    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0].subject).toBe("Hello Bob");
  });

  it("delivers to the provider again after restore and keeps earlier entries", async () => {
    envMock.SMTP_URL = undefined;
    envMock.MAIL_PROVIDER = "console";
    const outbox = capture();
    await sendGreeting("Ann");
    info.mockClear();

    outbox.restore();
    await sendGreeting("Bob", "bob@example.com");

    expect(info).toHaveBeenCalledWith(CONSOLE_LINE, expect.any(Object));
    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0].subject).toBe("Hello Ann");
  });

  it("reaches the SMTP transport after restore", async () => {
    sendMail.mockResolvedValue({ messageId: "<smtp-1@example.com>" });
    const outbox = capture();

    outbox.restore();
    const result = await sendGreeting("Ann");

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(outbox.sent).toEqual([]);
  });

  it("does not call the provider or log a console line while capturing under the console provider", async () => {
    envMock.SMTP_URL = undefined;
    envMock.MAIL_PROVIDER = "console";
    const outbox = capture();

    await sendGreeting("Ann");

    expect(info).not.toHaveBeenCalledWith(CONSOLE_LINE, expect.anything());
    expect(outbox.sent).toHaveLength(1);
  });

  it("simulates a provider failure and records the error", async () => {
    const outbox = capture({ fail: "mail.provider-failed" });

    const result = await sendGreeting("Ann");

    expect(result).toEqual({ ok: false, code: "mail.provider-failed" });
    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0].error).toBe("mail.provider-failed");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("returns whichever error code it was asked to simulate", async () => {
    const outbox = capture({ fail: "mail.invalid-header" });

    const result = await sendGreeting("Ann");

    expect(result).toEqual({ ok: false, code: "mail.invalid-header" });
    expect(outbox.sent[0].error).toBe("mail.invalid-header");
  });

  it("still rejects an invalid recipient and records nothing", async () => {
    const outbox = capture();

    const result = await sendGreeting("Ann", "bad");

    expect(result).toEqual({ ok: false, code: "mail.invalid-recipient" });
    expect(outbox.sent).toEqual([]);
  });

  it("still rejects a recipient with a header break and records nothing", async () => {
    const outbox = capture();

    const result = await sendGreeting("Ann", "ann@example.com\r\nBcc: x@y.z");

    expect(result).toEqual({ ok: false, code: "mail.invalid-recipient" });
    expect(outbox.sent).toEqual([]);
  });

  it("still throws MailPropsError for invalid props and records nothing", async () => {
    const outbox = capture();

    await expect(
      mail.sendEmail({
        template: fixtures.greeting,
        to: "ann@example.com",
        props: { name: 5 } as unknown as { name: string },
      }),
    ).rejects.toBeInstanceOf(mail.MailPropsError);
    expect(outbox.sent).toEqual([]);
  });

  it("still rejects an empty subject and records nothing", async () => {
    const outbox = capture();

    const result = await mail.sendEmail({
      to: "ann@example.com",
      subject: "",
      trustedHtml: "<p>Hi</p>",
    });

    expect(result).toEqual({ ok: false, code: "mail.invalid-header" });
    expect(outbox.sent).toEqual([]);
  });

  it("records a raw message with a null template id and null props", async () => {
    const outbox = capture();

    const result = await mail.sendEmail({
      to: "ann@example.com",
      subject: "Plain",
      trustedHtml: "<p>Hi</p>",
      locale: "en",
    });

    expect(result).toEqual({ ok: true, queued: false, id: null });
    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0]).toMatchObject({
      templateId: null,
      props: null,
      subject: "Plain",
      html: "<p>Hi</p>",
      text: "Hi",
      to: "ann@example.com",
      locale: "en",
    });
  });

  it("records the locale it was sent with", async () => {
    const outbox = capture();

    await mail.sendEmail({
      template: fixtures.greeting,
      to: "ann@example.com",
      props: { name: "Ann" },
      locale: "pl",
    });

    expect(outbox.sent[0].locale).toBe("pl");
  });

  it("throws when a second capture starts before restore", () => {
    capture();

    expect(() => testing.captureMail()).toThrow(
      new Error("captureMail is already active"),
    );
  });

  it("allows a new capture after restore", async () => {
    capture().restore();

    const outbox = capture();
    await sendGreeting("Ann");

    expect(outbox.sent).toHaveLength(1);
  });

  it("ignores a stale restore after a newer capture started", async () => {
    const stale = testing.captureMail();
    stale.restore();
    const current = capture();

    stale.restore();
    await sendGreeting("Ann");

    expect(current.sent).toHaveLength(1);
  });

  it("keeps the first capture working after a rejected second one", async () => {
    const first = capture();

    expect(() => testing.captureMail()).toThrow();
    await sendGreeting("Ann");

    expect(first.sent).toHaveLength(1);
  });

  it("marks a sensitive template as sensitive", async () => {
    const outbox = capture();

    await mail.sendEmail({
      template: fixtures.secret,
      to: "ann@example.com",
      props: {},
    });

    expect(outbox.sent[0].sensitive).toBe(true);
  });

  it("keeps a sensitive template sensitive when the call says sensitive false", async () => {
    const outbox = capture();

    await mail.sendEmail({
      template: fixtures.secret,
      to: "ann@example.com",
      props: {},
      sensitive: false,
    });

    expect(outbox.sent[0].sensitive).toBe(true);
  });

  it("marks a send sensitive when the call asks for it", async () => {
    const outbox = capture();

    await mail.sendEmail({
      template: fixtures.greeting,
      to: "ann@example.com",
      props: { name: "Ann" },
      sensitive: true,
    });

    expect(outbox.sent[0].sensitive).toBe(true);
  });
});
