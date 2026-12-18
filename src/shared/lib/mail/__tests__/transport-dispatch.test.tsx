// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const recordingSend = vi.hoisted(() => vi.fn());
const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));
const info = vi.hoisted(() => vi.fn());
const error = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
const debug = vi.hoisted(() => vi.fn());
const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: "rec" as string | undefined,
  SMTP_URL: undefined as string | undefined,
  SMTP_HOST: undefined as string | undefined,
  SMTP_PORT: 587,
  SMTP_USER: undefined as string | undefined,
  SMTP_PASS: undefined as string | undefined,
  SMTP_SECURE: false,
  EMAIL_FROM: "Acme <noreply@example.com>",
  TARGET_ENV: "test" as string,
  MAIL_MAX_MESSAGE_BYTES: 10485760,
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
  moduleMailTransports: [
    { module: "acme-mail", value: { id: "rec", send: recordingSend } },
  ],
  mailTransportDescriptors: [{ id: "rec", module: "acme-mail", enabled: true }],
  gatoConfig: {},
}));

type Mail = typeof import("@/shared/lib/mail");
type Testing = typeof import("@/shared/lib/mail/testing");

let mail: Mail;
let testing: Testing;
let cleanups: (() => void)[];

const UUID = /^[0-9a-f-]{36}$/;

const loggedText = () =>
  JSON.stringify([
    info.mock.calls,
    error.mock.calls,
    warn.mock.calls,
    debug.mock.calls,
  ]);

function sendRaw(extra: Record<string, unknown> = {}) {
  return mail.sendEmail({
    to: "anna@example.com",
    subject: "Hi",
    trustedHtml: "<p>Hi Anna</p>",
    text: "Hi Anna",
    delivery: "direct",
    ...extra,
  } as never);
}

function contextOf(call: number) {
  return recordingSend.mock.calls[call]?.[1];
}

function messageOf(call: number) {
  return recordingSend.mock.calls[call]?.[0];
}

function track<T extends { restore(): void }>(handle: T): T {
  cleanups.push(() => handle.restore());
  return handle;
}

beforeEach(async () => {
  envMock.MAIL_PROVIDER = "rec";
  envMock.SMTP_URL = undefined;
  envMock.SMTP_HOST = undefined;
  envMock.EMAIL_FROM = "Acme <noreply@example.com>";
  envMock.TARGET_ENV = "test";
  recordingSend.mockReset();
  recordingSend.mockResolvedValue({ id: "rec-1" });
  sendMail.mockReset();
  sendMail.mockResolvedValue({ messageId: "<smtp-1@example.com>" });
  info.mockReset();
  error.mockReset();
  warn.mockReset();
  debug.mockReset();
  cleanups = [];
  vi.resetModules();
  mail = await import("@/shared/lib/mail");
  testing = await import("@/shared/lib/mail/testing");
});

afterEach(() => {
  for (const cleanup of cleanups.reverse()) {
    cleanup();
  }
});

describe("a direct send through a module transport", () => {
  it("returns the transport id as the message id", async () => {
    await expect(sendRaw()).resolves.toEqual({
      ok: true,
      queued: false,
      id: "rec-1",
    });
  });

  it("hands the transport the parsed sender and the resolved message", async () => {
    await sendRaw();

    expect(recordingSend).toHaveBeenCalledTimes(1);
    expect(messageOf(0)).toEqual({
      from: { address: "noreply@example.com", name: "Acme" },
      to: "anna@example.com",
      subject: "Hi",
      html: "<p>Hi Anna</p>",
      text: "Hi Anna",
      headers: { "Auto-Submitted": "auto-generated" },
      attachments: [],
    });
  });

  it("hands the transport a direct context with attempt 1 and a fresh key", async () => {
    await sendRaw();

    const context = contextOf(0);
    expect(context).toEqual({
      templateId: null,
      sensitive: false,
      delivery: "direct",
      idempotencyKey: expect.stringMatching(UUID),
      attempt: 1,
      signal: expect.any(AbortSignal),
    });
    expect(context.signal.aborted).toBe(false);
  });

  it("gives every direct send its own idempotency key", async () => {
    await sendRaw();
    await sendRaw();

    expect(recordingSend).toHaveBeenCalledTimes(2);
    expect(contextOf(0).idempotencyKey).not.toBe(contextOf(1).idempotencyKey);
  });

  it("hands replyTo to the transport", async () => {
    await sendRaw({ replyTo: "help@acme.example" });

    expect(messageOf(0).replyTo).toBe("help@acme.example");
  });

  it("hands the sender name over the EMAIL_FROM address", async () => {
    await sendRaw({ senderName: "Acme Sp. z o.o." });

    expect(messageOf(0).from).toEqual({
      address: "noreply@example.com",
      name: "Acme Sp. z o.o.",
    });
  });

  it("hands a bare EMAIL_FROM address without a name", async () => {
    envMock.EMAIL_FROM = "noreply@example.com";

    await sendRaw();

    expect(messageOf(0).from).toEqual({ address: "noreply@example.com" });
  });

  it("hands in-memory attachments over as bytes with filename and content type", async () => {
    await sendRaw({
      attachments: [
        {
          filename: "a.txt",
          contentType: "text/plain",
          content: new TextEncoder().encode("hello"),
        },
      ],
    });

    const [attachment] = messageOf(0).attachments;
    expect(messageOf(0).attachments).toHaveLength(1);
    expect(attachment.filename).toBe("a.txt");
    expect(attachment.contentType).toBe("text/plain");
    expect(attachment.content).toBeInstanceOf(Uint8Array);
    expect(new TextDecoder().decode(attachment.content)).toBe("hello");
  });

  it("returns a null message id when the transport reports none", async () => {
    recordingSend.mockResolvedValue({ id: null });

    await expect(sendRaw()).resolves.toEqual({
      ok: true,
      queued: false,
      id: null,
    });
  });

  it("does not open SMTP when a module transport is selected", async () => {
    await sendRaw();

    expect(createTransport).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe("a sensitive template", () => {
  it("is sent directly with a sensitive context and its template id", async () => {
    const reset = mail.defineEmail({
      id: "test.reset",
      props: z.object({}),
      subject: () => "Reset",
      render: () => <p>Reset link</p>,
      sensitive: true,
    });

    const result = await mail.sendEmail({
      template: reset,
      to: "anna@example.com",
      props: {},
      locale: "en",
    });

    expect(result).toEqual({ ok: true, queued: false, id: "rec-1" });
    expect(recordingSend).toHaveBeenCalledTimes(1);
    expect(contextOf(0)).toMatchObject({
      templateId: "test.reset",
      sensitive: true,
      delivery: "direct",
    });
  });

  it("is sensitive when the call asks for it", async () => {
    await sendRaw({ sensitive: true });

    expect(contextOf(0).sensitive).toBe(true);
  });
});

describe("the test tap", () => {
  it("records the mail and never reaches the transport", async () => {
    const capture = track(testing.captureMail());

    const result = await sendRaw();

    expect(result).toEqual({ ok: true, queued: false, id: null });
    expect(recordingSend).not.toHaveBeenCalled();
    expect(capture.sent).toHaveLength(1);
    expect(capture.sent[0]?.delivery).toBe("direct");
  });

  it("simulates a failure without reaching the transport", async () => {
    const capture = track(
      testing.captureMail({ fail: "mail.provider-failed" }),
    );

    const result = await sendRaw();

    expect(result).toEqual({ ok: false, code: "mail.provider-failed" });
    expect(recordingSend).not.toHaveBeenCalled();
    expect(capture.sent).toHaveLength(1);
  });
});

describe("the console provider", () => {
  it("logs the console line and never reaches the module transport", async () => {
    envMock.MAIL_PROVIDER = "console";

    const result = await sendRaw();

    expect(result).toEqual({ ok: true, queued: false, id: null });
    expect(recordingSend).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith(
      "[MAIL] mail provider is console, email not sent",
      { toMasked: "an**@example.com", subject: "Hi" },
    );
  });
});

describe("a transport failure on the direct path", () => {
  const permanent = () =>
    new mail.MailTransportError("550 <anna@example.com> rejected", {
      permanent: true,
      status: "550",
    });

  it("returns provider-failed for a permanent refusal", async () => {
    recordingSend.mockRejectedValue(permanent());

    await expect(sendRaw()).resolves.toEqual({
      ok: false,
      code: "mail.provider-failed",
    });
  });

  it("logs the failure line with the masked address and the redacted error only", async () => {
    recordingSend.mockRejectedValue(permanent());

    await sendRaw();

    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]).toEqual([
      "[MAIL] Failed to send email",
      {
        toMasked: "an**@example.com",
        err: "550 <an**@example.com> rejected",
      },
    ]);
    expect(loggedText()).not.toContain("anna@example.com");
  });

  it("returns provider-failed for a transient error too, on the direct path", async () => {
    recordingSend.mockRejectedValue(new Error("socket hang up"));

    await expect(sendRaw()).resolves.toEqual({
      ok: false,
      code: "mail.provider-failed",
    });
    expect(error.mock.calls[0]?.[1]).toEqual({
      toMasked: "an**@example.com",
      err: "socket hang up",
    });
  });

  it("adds the template id and organization id to the failure line", async () => {
    recordingSend.mockRejectedValue(new Error("socket hang up"));
    const greeting = mail.defineEmail({
      id: "test.greeting",
      props: z.object({}),
      subject: () => "Hello",
      render: () => <p>Hello</p>,
    });

    await mail.sendEmail({
      template: greeting,
      to: "anna@example.com",
      props: {},
      locale: "en",
      delivery: "direct",
      organizationId: "org-a",
    });

    expect(error.mock.calls[0]).toEqual([
      "[MAIL] Failed to send email",
      {
        toMasked: "an**@example.com",
        templateId: "test.greeting",
        organizationId: "org-a",
        err: "socket hang up",
      },
    ]);
  });
});

describe("useMailTransport", () => {
  const override = vi.fn();
  const overrideTransport = { id: "override", send: override };

  beforeEach(() => {
    override.mockReset();
    override.mockResolvedValue({ id: "override-1" });
    envMock.MAIL_PROVIDER = "smtp";
    envMock.SMTP_URL = "smtp://127.0.0.1:1025";
  });

  it("sends through the given transport instead of the configured one", async () => {
    track(testing.useMailTransport(overrideTransport));

    const result = await sendRaw();

    expect(result).toEqual({ ok: true, queued: false, id: "override-1" });
    expect(override).toHaveBeenCalledTimes(1);
    expect(override.mock.calls[0]?.[1]).toMatchObject({ delivery: "direct" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("refuses a second override while the first is active", () => {
    track(testing.useMailTransport(overrideTransport));

    expect(() => testing.useMailTransport(overrideTransport)).toThrow(
      "useMailTransport is already active",
    );
  });

  it("sends through SMTP again after restore", async () => {
    testing.useMailTransport(overrideTransport).restore();

    const result = await sendRaw();

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    expect(override).not.toHaveBeenCalled();
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("can be used again after restore", () => {
    testing.useMailTransport(overrideTransport).restore();

    expect(() =>
      track(testing.useMailTransport(overrideTransport)),
    ).not.toThrow();
  });

  it("keeps a newer override when an older handle is restored again", async () => {
    const older = vi.fn();
    const first = testing.useMailTransport({ id: "older", send: older });
    first.restore();
    track(testing.useMailTransport(overrideTransport));

    first.restore();
    const result = await sendRaw();

    expect(result).toEqual({ ok: true, queued: false, id: "override-1" });
    expect(override).toHaveBeenCalledTimes(1);
    expect(older).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("leaves the decision to captureMail when both are active", async () => {
    track(testing.useMailTransport(overrideTransport));
    const capture = track(testing.captureMail());

    const result = await sendRaw();

    expect(result).toEqual({ ok: true, queued: false, id: null });
    expect(override).not.toHaveBeenCalled();
    expect(capture.sent).toHaveLength(1);
  });

  it("still refuses an invalid recipient before reaching the transport", async () => {
    track(testing.useMailTransport(overrideTransport));

    const result = await sendRaw({ to: "not-an-address" });

    expect(result).toEqual({ ok: false, code: "mail.invalid-recipient" });
    expect(override).not.toHaveBeenCalled();
  });

  it("dispatches queued mail through the given transport", async () => {
    track(testing.useMailTransport(overrideTransport));

    const outcome = await mail.deliverQueuedMail(
      { to: "anna@example.com", subject: "Hi", html: "<p>x</p>", text: "x" },
      { organizationId: "org-1", jobId: "job-7", attempt: 1 },
    );

    expect(outcome).toEqual({ ok: true });
    expect(override).toHaveBeenCalledTimes(1);
    expect(override.mock.calls[0]?.[1]).toMatchObject({
      delivery: "queued",
      idempotencyKey: "job-7",
    });
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe("the translated provider failure", () => {
  it("reads the same message key for a module transport failure", () => {
    expect(mail.MAIL_ERROR_MESSAGE_KEYS["mail.provider-failed"]).toBe(
      "mail.errors.provider-failed",
    );
  });

  it("has the documented pl and en texts", async () => {
    const en = (await import("@/app/messages/en.json")).default as {
      mail: { errors: Record<string, string> };
    };
    const pl = (await import("@/app/messages/pl.json")).default as {
      mail: { errors: Record<string, string> };
    };

    expect(pl.mail.errors["provider-failed"]).toBe(
      "Nie udało się wysłać wiadomości",
    );
    expect(en.mail.errors["provider-failed"]).toBe(
      "The email could not be sent",
    );
  });
});
