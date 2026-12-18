// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const recordingSend = vi.hoisted(() => vi.fn());
const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));
const info = vi.hoisted(() => vi.fn());
const error = vi.hoisted(() => vi.fn());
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
  logger: { info, error, warn: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/server-registry.generated", () => ({
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailAttachmentSources: [],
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
let capture: ReturnType<Testing["captureMail"]> | null;

const UUID = /^[0-9a-f-]{36}$/;

const MESSAGE = {
  to: "anna@example.com",
  subject: "Hi",
  html: "<p>x</p>",
  text: "x",
};

const JOB = { organizationId: "org-1", jobId: "job-7", attempt: 2 };

function rejected550() {
  return new mail.MailTransportError("550 <anna@example.com> rejected", {
    permanent: true,
    status: "550",
  });
}

async function rejection(promise: Promise<unknown>): Promise<Error> {
  const outcome = await promise.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(outcome).toBeInstanceOf(Error);
  return outcome as Error;
}

beforeEach(async () => {
  envMock.MAIL_PROVIDER = "rec";
  envMock.SMTP_URL = undefined;
  envMock.SMTP_HOST = undefined;
  envMock.TARGET_ENV = "test";
  recordingSend.mockReset();
  recordingSend.mockResolvedValue({ id: "rec-1" });
  sendMail.mockReset();
  sendMail.mockResolvedValue({ messageId: "<smtp-1@example.com>" });
  info.mockReset();
  error.mockReset();
  capture = null;
  vi.resetModules();
  mail = await import("@/shared/lib/mail");
  testing = await import("@/shared/lib/mail/testing");
});

afterEach(() => {
  capture?.restore();
});

describe("deliverQueuedMail through a module transport", () => {
  it("resolves ok when the transport accepts the mail", async () => {
    await expect(mail.deliverQueuedMail(MESSAGE, JOB)).resolves.toEqual({
      ok: true,
    });
  });

  it("hands the transport the parsed sender and the message", async () => {
    await mail.deliverQueuedMail(MESSAGE, JOB);

    expect(recordingSend).toHaveBeenCalledTimes(1);
    expect(recordingSend.mock.calls[0]?.[0]).toEqual({
      from: { address: "noreply@example.com", name: "Acme" },
      to: "anna@example.com",
      subject: "Hi",
      html: "<p>x</p>",
      text: "x",
      headers: { "Auto-Submitted": "auto-generated" },
      attachments: [],
    });
  });

  it("uses the job id as the idempotency key and passes the attempt", async () => {
    await mail.deliverQueuedMail(MESSAGE, JOB);

    expect(recordingSend.mock.calls[0]?.[1]).toMatchObject({
      delivery: "queued",
      idempotencyKey: "job-7",
      attempt: 2,
    });
  });

  it("keeps the same idempotency key on a retry of the same job", async () => {
    await mail.deliverQueuedMail(MESSAGE, { ...JOB, attempt: 1 });
    await mail.deliverQueuedMail(MESSAGE, { ...JOB, attempt: 2 });

    expect(recordingSend.mock.calls[0]?.[1].idempotencyKey).toBe("job-7");
    expect(recordingSend.mock.calls[1]?.[1].idempotencyKey).toBe("job-7");
    expect(recordingSend.mock.calls[1]?.[1].attempt).toBe(2);
  });

  it("passes the template id and marks queued mail as not sensitive", async () => {
    await mail.deliverQueuedMail(
      { ...MESSAGE, templateId: "users.welcome" },
      JOB,
    );

    expect(recordingSend.mock.calls[0]?.[1]).toMatchObject({
      templateId: "users.welcome",
      sensitive: false,
    });
  });

  it("passes a null template id for a message without one", async () => {
    await mail.deliverQueuedMail(MESSAGE, JOB);

    expect(recordingSend.mock.calls[0]?.[1].templateId).toBeNull();
  });

  it("falls back to a random idempotency key and attempt 1 without a job id", async () => {
    await mail.deliverQueuedMail(MESSAGE, { organizationId: "org-1" });

    const context = recordingSend.mock.calls[0]?.[1];
    expect(context.idempotencyKey).toMatch(UUID);
    expect(context.attempt).toBe(1);
  });

  it("falls back to a random idempotency key without any options", async () => {
    await mail.deliverQueuedMail(MESSAGE);

    const context = recordingSend.mock.calls[0]?.[1];
    expect(context.idempotencyKey).toMatch(UUID);
    expect(context.attempt).toBe(1);
    expect(context.signal.aborted).toBe(false);
  });

  it("hands the transport the very signal it was given", async () => {
    const controller = new AbortController();

    await mail.deliverQueuedMail(MESSAGE, {
      ...JOB,
      signal: controller.signal,
    });

    expect(recordingSend.mock.calls[0]?.[1].signal).toBe(controller.signal);
  });

  it("hands replyTo and the sender name to the transport", async () => {
    await mail.deliverQueuedMail(
      {
        ...MESSAGE,
        replyTo: "help@acme.example",
        senderName: "Acme Sp. z o.o.",
      },
      JOB,
    );

    const message = recordingSend.mock.calls[0]?.[0];
    expect(message.replyTo).toBe("help@acme.example");
    expect(message.from).toEqual({
      address: "noreply@example.com",
      name: "Acme Sp. z o.o.",
    });
  });

  it("does not reach the transport while captureMail is active", async () => {
    capture = testing.captureMail();

    await expect(mail.deliverQueuedMail(MESSAGE, JOB)).resolves.toEqual({
      ok: true,
    });
    expect(recordingSend).not.toHaveBeenCalled();
  });

  it("does not reach the transport under the console provider", async () => {
    envMock.MAIL_PROVIDER = "console";

    await expect(mail.deliverQueuedMail(MESSAGE, JOB)).resolves.toEqual({
      ok: true,
    });
    expect(recordingSend).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith(
      "[MAIL] mail provider is console, queued email not sent",
      { toMasked: "an**@example.com", subject: "Hi" },
    );
  });

  it("refuses an invalid recipient without reaching the transport", async () => {
    await expect(
      mail.deliverQueuedMail({ ...MESSAGE, to: "not-an-address" }, JOB),
    ).resolves.toEqual({ ok: false, code: "mail.invalid-recipient" });
    expect(recordingSend).not.toHaveBeenCalled();
  });
});

describe("a permanent transport failure on the queued path", () => {
  it("resolves a refusal with the status and the redacted reason instead of throwing", async () => {
    recordingSend.mockRejectedValue(rejected550());

    await expect(mail.deliverQueuedMail(MESSAGE, JOB)).resolves.toEqual({
      ok: false,
      code: "mail.provider-failed",
      status: "550",
      reason: "550 <an**@example.com> rejected",
    });
  });

  it("leaves the status out of a permanent refusal that has none", async () => {
    recordingSend.mockRejectedValue(
      new mail.MailTransportError("sender not verified", { permanent: true }),
    );

    const outcome = await mail.deliverQueuedMail(MESSAGE, JOB);

    expect(outcome).toMatchObject({
      ok: false,
      code: "mail.provider-failed",
      reason: "sender not verified",
    });
    expect((outcome as { status?: string }).status).toBeUndefined();
  });

  it("calls the transport exactly once", async () => {
    recordingSend.mockRejectedValue(rejected550());

    await mail.deliverQueuedMail(MESSAGE, JOB);

    expect(recordingSend).toHaveBeenCalledTimes(1);
  });
});

describe("a transient transport failure on the queued path", () => {
  it("rejects with the provider failure of a plain error so the job retries", async () => {
    recordingSend.mockRejectedValue(new Error("socket hang up"));

    const failure = await rejection(mail.deliverQueuedMail(MESSAGE, JOB));

    expect(failure.message).toBe("mail provider failed: socket hang up");
  });

  it("rejects with the status of a transient MailTransportError", async () => {
    recordingSend.mockRejectedValue(
      new mail.MailTransportError("try later", {
        permanent: false,
        status: "421",
      }),
    );

    const failure = await rejection(mail.deliverQueuedMail(MESSAGE, JOB));

    expect(failure.message).toBe("mail provider failed (421): try later");
  });

  it("masks the recipient inside a transient failure", async () => {
    recordingSend.mockRejectedValue(new Error("anna@example.com is busy"));

    const failure = await rejection(mail.deliverQueuedMail(MESSAGE, JOB));

    expect(failure.message).toBe(
      "mail provider failed: an**@example.com is busy",
    );
  });
});

describe("the built-in SMTP transport on the queued path", () => {
  beforeEach(() => {
    envMock.MAIL_PROVIDER = undefined;
    envMock.SMTP_URL = "smtp://127.0.0.1:1025";
  });

  it("sends with the parsed sender object", async () => {
    await expect(mail.deliverQueuedMail(MESSAGE, JOB)).resolves.toEqual({
      ok: true,
    });

    expect(recordingSend).not.toHaveBeenCalled();
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0]?.[0]).toMatchObject({
      from: { name: "Acme", address: "noreply@example.com" },
      to: "anna@example.com",
      headers: { "Auto-Submitted": "auto-generated" },
    });
  });

  it("resolves a refusal for a permanent 550 envelope error", async () => {
    sendMail.mockRejectedValue(
      Object.assign(new Error("rejected"), {
        code: "EENVELOPE",
        responseCode: 550,
      }),
    );

    await expect(mail.deliverQueuedMail(MESSAGE, JOB)).resolves.toEqual({
      ok: false,
      code: "mail.provider-failed",
      status: "EENVELOPE 550",
      reason: "rejected",
    });
  });

  it("rejects with today's text for a refused connection", async () => {
    sendMail.mockRejectedValue(
      Object.assign(new Error("refused"), { code: "ECONNECTION" }),
    );

    const failure = await rejection(mail.deliverQueuedMail(MESSAGE, JOB));

    expect(failure.message).toBe("mail provider failed (ECONNECTION): refused");
  });

  it("rejects for a temporary 450 refusal even though it carries EENVELOPE", async () => {
    sendMail.mockRejectedValue(
      Object.assign(new Error("mailbox busy"), {
        code: "EENVELOPE",
        responseCode: 450,
      }),
    );

    const failure = await rejection(mail.deliverQueuedMail(MESSAGE, JOB));

    expect(failure.message).toBe(
      "mail provider failed (EENVELOPE 450): mailbox busy",
    );
  });
});
