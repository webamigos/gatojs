// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));
const info = vi.hoisted(() => vi.fn());
const error = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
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
  logger: { info, error, warn, debug: vi.fn() },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));

type RunSendMail = typeof import("../send-mail-job").runSendMail;
type Testing = typeof import("@/shared/lib/mail/testing");
type JobsLib = typeof import("@/shared/lib/jobs");

let runSendMail: RunSendMail;
let testing: Testing;
let JobFailure: JobsLib["JobFailure"];

const PAYLOAD = {
  to: "ann@example.com",
  subject: "Hello Ann",
  html: "<p>Hello Ann</p>",
  text: "Hello Ann",
  templateId: "test.greeting",
};

async function rejection(promise: Promise<unknown>): Promise<Error> {
  const outcome = await promise.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(outcome).toBeInstanceOf(Error);
  return outcome as Error;
}

beforeEach(async () => {
  envMock.MAIL_PROVIDER = undefined;
  envMock.SMTP_URL = "smtp://127.0.0.1:1025";
  envMock.EMAIL_FROM = "Gato Project <noreply@example.com>";
  sendMail.mockReset();
  sendMail.mockResolvedValue({ messageId: "<smtp-1@example.com>" });
  info.mockReset();
  error.mockReset();
  warn.mockReset();
  vi.resetModules();
  ({ runSendMail } = await import("../send-mail-job"));
  testing = await import("@/shared/lib/mail/testing");
  ({ JobFailure } = await import("@/shared/lib/jobs"));
});

describe("runSendMail", () => {
  it("delivers the payload through SMTP with the configured sender and the auto-submitted header", async () => {
    await runSendMail(PAYLOAD);

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0]?.[0]).toMatchObject({
      from: { name: "Gato Project", address: "noreply@example.com" },
      to: "ann@example.com",
      subject: "Hello Ann",
      html: "<p>Hello Ann</p>",
      text: "Hello Ann",
    });
    expect(sendMail.mock.calls[0]?.[0].headers).toEqual({
      "Auto-Submitted": "auto-generated",
    });
  });

  it("delivers through a transport set with useMailTransport", async () => {
    const transportSend = vi.fn();
    transportSend.mockResolvedValue({ id: "rec-1" });
    const transport = testing.useMailTransport({
      id: "rec",
      send: transportSend,
    });

    try {
      await runSendMail(PAYLOAD);
    } finally {
      transport.restore();
    }

    expect(transportSend).toHaveBeenCalledTimes(1);
    expect(transportSend.mock.calls[0]?.[0]).toMatchObject({
      from: { name: "Gato Project", address: "noreply@example.com" },
      to: "ann@example.com",
      subject: "Hello Ann",
    });
    expect(transportSend.mock.calls[0]?.[1]).toMatchObject({
      delivery: "queued",
      templateId: "test.greeting",
      sensitive: false,
    });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("reads EMAIL_FROM when the job runs, not when it was loaded", async () => {
    envMock.EMAIL_FROM = "Later Sender <later@example.com>";

    await runSendMail(PAYLOAD);

    expect(sendMail.mock.calls[0]?.[0]).toMatchObject({
      from: { name: "Later Sender", address: "later@example.com" },
    });
  });

  it("delivers a payload without a template id", async () => {
    const withoutTemplate: Record<string, unknown> = { ...PAYLOAD };
    delete withoutTemplate.templateId;

    await runSendMail(withoutTemplate as typeof PAYLOAD);

    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("throws a plain retryable Error when a module transport throws a plain error", async () => {
    const transport = testing.useMailTransport({
      id: "rec",
      send: async () => {
        throw new Error("rate limited");
      },
    });

    try {
      const failure = await rejection(runSendMail(PAYLOAD));

      expect(failure).not.toBeInstanceOf(JobFailure);
      expect(failure.message).toBe("mail provider failed: rate limited");
    } finally {
      transport.restore();
    }
  });

  it("throws a plain retryable Error when the SMTP transport fails", async () => {
    sendMail.mockRejectedValue(new Error("connection refused"));

    const failure = await rejection(runSendMail(PAYLOAD));

    expect(failure).not.toBeInstanceOf(JobFailure);
  });

  it.each([
    ["not an address", "bad"],
    ["an empty string", ""],
    ["two addresses", "ann@example.com,bob@example.com"],
    [
      "an address with a header break",
      "ann@example.com\r\nBcc: eve@example.com",
    ],
  ])(
    "fails for good without sending for a recipient that is %s",
    async (_label, to) => {
      const failure = await rejection(runSendMail({ ...PAYLOAD, to }));

      expect(failure).toBeInstanceOf(JobFailure);
      expect((failure as InstanceType<typeof JobFailure>).retryable).toBe(
        false,
      );
      expect(failure.message).toContain("mail.invalid-recipient");
      expect(sendMail).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["an empty string", ""],
    ["a header break", "Hi\r\nBcc: x@y.z"],
  ])(
    "fails for good without sending for a subject that is %s",
    async (_label, subject) => {
      const failure = await rejection(runSendMail({ ...PAYLOAD, subject }));

      expect(failure).toBeInstanceOf(JobFailure);
      expect((failure as InstanceType<typeof JobFailure>).retryable).toBe(
        false,
      );
      expect(failure.message).toContain("mail.invalid-header");
      expect(sendMail).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      "an SMTP code and response code",
      Object.assign(new Error("x"), {
        code: "ECONNREFUSED",
        responseCode: 421,
      }),
      "mail provider failed (ECONNREFUSED 421): x",
    ],
    [
      "only a code",
      Object.assign(new Error("x"), { code: "ETIMEDOUT" }),
      "mail provider failed (ETIMEDOUT): x",
    ],
    [
      "only a numeric 4xx response code",
      Object.assign(new Error("x"), { responseCode: 451 }),
      "mail provider failed (451): x",
    ],
    ["no code at all", new Error("x"), "mail provider failed: x"],
    [
      "a code that is neither string nor number",
      Object.assign(new Error("x"), {
        code: { nested: true },
        responseCode: null,
      }),
      "mail provider failed: x",
    ],
    ["a string rejection", "boom", "mail provider failed: boom"],
    ["a null rejection", null, "mail provider failed: null"],
  ])(
    "reports a provider failure with %s",
    async (_label, rejected, expectedMessage) => {
      sendMail.mockRejectedValue(rejected);

      const failure = await rejection(runSendMail(PAYLOAD));

      expect(failure).not.toBeInstanceOf(JobFailure);
      expect(failure.message).toBe(expectedMessage);
    },
  );

  it("masks the recipient address inside a transient provider failure message", async () => {
    sendMail.mockRejectedValue(
      Object.assign(new Error("450 ann@example.com mailbox busy"), {
        code: "EENVELOPE",
        responseCode: 450,
      }),
    );

    const failure = await rejection(runSendMail(PAYLOAD));

    expect(failure).not.toBeInstanceOf(JobFailure);
    expect(failure.message).toBe(
      "mail provider failed (EENVELOPE 450): 450 an*@example.com mailbox busy",
    );
  });

  it.each([
    [
      "a 550 envelope refusal",
      Object.assign(new Error("550 ann@example.com rejected"), {
        code: "EENVELOPE",
        responseCode: 550,
      }),
    ],
    [
      "only a numeric 5xx response code",
      Object.assign(new Error("x"), { responseCode: 550 }),
    ],
    [
      "an auth failure without a response code",
      Object.assign(new Error("bad credentials"), { code: "EAUTH" }),
    ],
  ])(
    "fails for good without a retry for %s over SMTP",
    async (_label, rejected) => {
      sendMail.mockRejectedValue(rejected);

      const failure = await rejection(runSendMail(PAYLOAD));

      expect(failure).toBeInstanceOf(JobFailure);
      expect((failure as InstanceType<typeof JobFailure>).retryable).toBe(
        false,
      );
      expect(failure.message).toContain("mail.provider-failed");
      expect(failure.message).not.toContain("ann@example.com");
      expect(sendMail).toHaveBeenCalledTimes(1);
    },
  );

  it("logs the console delivery without a templateId key when the payload has none", async () => {
    envMock.MAIL_PROVIDER = "console";
    const withoutTemplate: Record<string, unknown> = { ...PAYLOAD };
    delete withoutTemplate.templateId;

    await runSendMail(withoutTemplate as typeof PAYLOAD);

    expect(info).toHaveBeenCalledTimes(1);
    const fields = info.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(Object.keys(fields)).not.toContain("templateId");
    expect(fields.subject).toBe("Hello Ann");
  });

  it("logs the console delivery with the templateId when the payload has one", async () => {
    envMock.MAIL_PROVIDER = "console";

    await runSendMail(PAYLOAD);

    expect(info.mock.calls[0]?.[1]).toMatchObject({
      templateId: "test.greeting",
    });
  });

  it("does not send under the console provider and resolves", async () => {
    envMock.MAIL_PROVIDER = "console";

    await expect(runSendMail(PAYLOAD)).resolves.toBeUndefined();

    expect(sendMail).not.toHaveBeenCalled();
  });

  it("neither delivers nor records under an active captureMail", async () => {
    const capture = testing.captureMail();

    await expect(runSendMail(PAYLOAD)).resolves.toBeUndefined();

    expect(capture.sent).toEqual([]);
    expect(sendMail).not.toHaveBeenCalled();
    capture.restore();
  });

  it("delivers again after the capture is restored", async () => {
    testing.captureMail().restore();

    await runSendMail(PAYLOAD);

    expect(sendMail).toHaveBeenCalledTimes(1);
  });
});

describe("runSendMail job context", () => {
  async function runWithTransport<T>(
    send: (...args: never[]) => Promise<{ id: string | null }>,
    run: () => Promise<T>,
  ): Promise<T> {
    const transport = testing.useMailTransport({
      id: "rec",
      send: send as never,
    });
    try {
      return await run();
    } finally {
      transport.restore();
    }
  }

  it("passes the job id as the idempotency key, the attempt and the very same signal to the transport", async () => {
    const transportSend = vi.fn().mockResolvedValue({ id: "rec-1" });
    const controller = new AbortController();

    await runWithTransport(transportSend, () =>
      runSendMail(PAYLOAD, {
        organizationId: "org-1",
        jobId: "job-7",
        attempt: 1,
        signal: controller.signal,
      }),
    );

    expect(transportSend).toHaveBeenCalledTimes(1);
    const context = transportSend.mock.calls[0]?.[1];
    expect(context.idempotencyKey).toBe("job-7");
    expect(context.attempt).toBe(1);
    expect(context.signal).toBe(controller.signal);
    expect(context.delivery).toBe("queued");
  });

  it("keeps the job id and reports attempt 2 on a retry of the same job", async () => {
    const transportSend = vi.fn().mockResolvedValue({ id: "rec-1" });

    await runWithTransport(transportSend, () =>
      runSendMail(PAYLOAD, {
        organizationId: "org-1",
        jobId: "job-7",
        attempt: 2,
        signal: new AbortController().signal,
      }),
    );

    const context = transportSend.mock.calls[0]?.[1];
    expect(context.idempotencyKey).toBe("job-7");
    expect(context.attempt).toBe(2);
  });

  it("reports the attempt and job id of the context it was given, not fixed ones", async () => {
    const transportSend = vi.fn().mockResolvedValue({ id: "rec-1" });

    await runWithTransport(transportSend, () =>
      runSendMail(PAYLOAD, {
        organizationId: undefined,
        jobId: "job-99",
        attempt: 5,
        signal: new AbortController().signal,
      }),
    );

    const context = transportSend.mock.calls[0]?.[1];
    expect(context.idempotencyKey).toBe("job-99");
    expect(context.attempt).toBe(5);
  });

  it("hands the transport an aborted signal when the job was aborted before the call", async () => {
    const transportSend = vi.fn().mockResolvedValue({ id: "rec-1" });
    const controller = new AbortController();
    controller.abort();

    await runWithTransport(transportSend, () =>
      runSendMail(PAYLOAD, {
        organizationId: "org-1",
        jobId: "job-7",
        attempt: 1,
        signal: controller.signal,
      }),
    );

    const context = transportSend.mock.calls[0]?.[1];
    expect(context.signal.aborted).toBe(true);
    expect(context.signal).toBe(controller.signal);
  });

  it("hands the transport a live signal when the job was not aborted", async () => {
    const transportSend = vi.fn().mockResolvedValue({ id: "rec-1" });
    const controller = new AbortController();

    await runWithTransport(transportSend, () =>
      runSendMail(PAYLOAD, {
        organizationId: "org-1",
        jobId: "job-7",
        attempt: 1,
        signal: controller.signal,
      }),
    );

    expect(transportSend.mock.calls[0]?.[1].signal.aborted).toBe(false);
  });

  it("fails for good with the status and the reason in the message when a transport refuses permanently", async () => {
    const { MailTransportError } = await import("@/shared/lib/mail");
    const transportSend = vi
      .fn()
      .mockRejectedValue(
        new MailTransportError("rejected", { permanent: true, status: "550" }),
      );

    const failure = await runWithTransport(transportSend, () =>
      rejection(
        runSendMail(PAYLOAD, {
          organizationId: "org-1",
          jobId: "job-7",
          attempt: 1,
          signal: new AbortController().signal,
        }),
      ),
    );

    expect(failure).toBeInstanceOf(JobFailure);
    expect((failure as InstanceType<typeof JobFailure>).retryable).toBe(false);
    expect(failure.message).toBe(
      "queued mail refused: mail.provider-failed (550): rejected",
    );
    expect(transportSend).toHaveBeenCalledTimes(1);
  });

  it("leaves out the status when a permanent refusal has none", async () => {
    const { MailTransportError } = await import("@/shared/lib/mail");
    const transportSend = vi
      .fn()
      .mockRejectedValue(
        new MailTransportError("rejected", { permanent: true }),
      );

    const failure = await runWithTransport(transportSend, () =>
      rejection(
        runSendMail(PAYLOAD, {
          organizationId: "org-1",
          jobId: "job-7",
          attempt: 1,
          signal: new AbortController().signal,
        }),
      ),
    );

    expect(failure).toBeInstanceOf(JobFailure);
    expect(failure.message).toBe(
      "queued mail refused: mail.provider-failed: rejected",
    );
  });

  it("throws a plain retryable Error for a transient transport failure inside a job", async () => {
    const transportSend = vi
      .fn()
      .mockRejectedValue(new Error("socket hang up"));

    const failure = await runWithTransport(transportSend, () =>
      rejection(
        runSendMail(PAYLOAD, {
          organizationId: "org-1",
          jobId: "job-7",
          attempt: 1,
          signal: new AbortController().signal,
        }),
      ),
    );

    expect(failure).not.toBeInstanceOf(JobFailure);
    expect(failure.message).toBe("mail provider failed: socket hang up");
  });

  it("retries a transient MailTransportError instead of failing for good", async () => {
    const { MailTransportError } = await import("@/shared/lib/mail");
    const transportSend = vi.fn().mockRejectedValue(
      new MailTransportError("slow down", {
        permanent: false,
        status: "429",
      }),
    );

    const failure = await runWithTransport(transportSend, () =>
      rejection(
        runSendMail(PAYLOAD, {
          organizationId: "org-1",
          jobId: "job-7",
          attempt: 1,
          signal: new AbortController().signal,
        }),
      ),
    );

    expect(failure).not.toBeInstanceOf(JobFailure);
  });
});
