// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));
const info = vi.hoisted(() => vi.fn());
const error = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
const enqueueJob = vi.hoisted(() => vi.fn());
const observeMail = vi.hoisted(() => vi.fn());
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
const registry = vi.hoisted(() => ({
  moduleJobs: [] as unknown[],
  jobRuntimes: [] as unknown[],
}));

vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info, error, warn, debug: vi.fn() },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/shared/lib/jobs/enqueue-job", () => ({ enqueueJob }));
vi.mock("@/shared/lib/mail/observe", () => ({ observeMail }));
vi.mock("@/server-registry.generated", () => ({
  get moduleJobs() {
    return registry.moduleJobs;
  },
  moduleSchedules: [],
  get jobRuntimes() {
    return registry.jobRuntimes;
  },
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
}));

type Mail = typeof import("@/shared/lib/mail");
type Queue = typeof import("@/shared/lib/mail/queue");
type Runtime = typeof import("@/shared/lib/jobs/runtime");

let mail: Mail;
let queue: Queue;
let runtime: Runtime;

function sendRaw(extra: Record<string, unknown> = {}) {
  return mail.sendEmail({
    subject: "Hello Ann",
    trustedHtml: "<p>Hello Ann</p>",
    to: "ann@example.com",
    organizationId: "org-a",
    ...extra,
  } as never);
}

function payloadError(code: string, message: string): Error {
  return new runtime.JobPayloadError(message, code as never);
}

beforeEach(async () => {
  envMock.MAIL_PROVIDER = undefined;
  envMock.SMTP_URL = "smtp://127.0.0.1:1025";
  envMock.SMTP_HOST = undefined;
  sendMail.mockReset();
  sendMail.mockResolvedValue({ messageId: "<smtp-1@example.com>" });
  info.mockReset();
  error.mockReset();
  warn.mockReset();
  enqueueJob.mockReset();
  enqueueJob.mockResolvedValue({ outboxId: "o1", duplicate: false });
  observeMail.mockReset();
  registry.jobRuntimes.splice(0, registry.jobRuntimes.length, {
    via: "outbox",
  });
  vi.resetModules();
  mail = await import("@/shared/lib/mail");
  queue = await import("@/shared/lib/mail/queue");
  runtime = await import("@/shared/lib/jobs/runtime");
});

describe("enqueueMail", () => {
  it("rethrows an unexpected enqueue failure", async () => {
    enqueueJob.mockRejectedValue(new Error("db down"));

    await expect(
      queue.enqueueMail(
        {
          to: "ann@example.com",
          subject: "Hello Ann",
          html: "<p>x</p>",
          text: "x",
          templateId: null,
        },
        { organizationId: "org-a" },
      ),
    ).rejects.toThrow("db down");
  });

  it("stores exactly the mail origin for an organization mail", async () => {
    await sendRaw({ delivery: "queued", idempotencyKey: "k-1" });

    expect(enqueueJob).toHaveBeenCalledTimes(1);
    expect(enqueueJob.mock.calls[0]?.[0]).toEqual({
      organizationId: "org-a",
      actorUserId: null,
      serviceMode: false,
      reason: "mail",
    });
    expect(enqueueJob.mock.calls[0]?.[1]).toBe("jobs.send-mail");
    expect(enqueueJob.mock.calls[0]?.[3]).toMatchObject({ jobKey: "k-1" });
  });

  it("stores the mail origin with a null organization for a system mail", async () => {
    await sendRaw({ delivery: "queued", organizationId: undefined });

    expect(enqueueJob.mock.calls[0]?.[0]).toEqual({
      organizationId: null,
      actorUserId: null,
      serviceMode: false,
      reason: "mail",
    });
    expect(enqueueJob.mock.calls[0]?.[1]).toBe("jobs.send-system-mail");
  });
});

describe("sendEmail when enqueueing throws unexpectedly", () => {
  it.each(["auto", "queued"])(
    "returns mail.queue-failed with delivery %s and never delivers directly",
    async (delivery) => {
      enqueueJob.mockRejectedValue(new Error("db down"));

      const result = await sendRaw({ delivery });

      expect(result).toEqual({ ok: false, code: "mail.queue-failed" });
      expect(sendMail).not.toHaveBeenCalled();
    },
  );

  it("logs the error name, not its message, and no address", async () => {
    enqueueJob.mockRejectedValue(new Error("db down"));

    await sendRaw({ delivery: "auto" });

    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[1]).toMatchObject({ err: "Error" });
    const logged = JSON.stringify(error.mock.calls);
    expect(logged).not.toContain("db down");
    expect(logged).not.toContain("ann@example.com");
  });

  it("records the failure once as a queued entry with mail.queue-failed", async () => {
    enqueueJob.mockRejectedValue(new Error("db down"));

    await sendRaw({ delivery: "queued" });

    expect(observeMail).toHaveBeenCalledTimes(1);
    expect(observeMail.mock.calls[0]?.[0]).toMatchObject({
      delivery: "queued",
      error: "mail.queue-failed",
    });
  });
});

describe("sendEmail when the jobs runtime is unavailable at enqueue time", () => {
  it("delivers directly without a warning for delivery auto", async () => {
    enqueueJob.mockRejectedValue(new runtime.JobsUnavailableError());

    const result = await sendRaw({ delivery: "auto" });

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it("fails with mail.queue-failed for delivery queued", async () => {
    enqueueJob.mockRejectedValue(new runtime.JobsUnavailableError());

    const result = await sendRaw({ delivery: "queued" });

    expect(result).toEqual({ ok: false, code: "mail.queue-failed" });
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe("sendEmail decides on the job error code, not its message", () => {
  it("returns mail.too-large for a too-large code with an unrelated message", async () => {
    enqueueJob.mockRejectedValue(payloadError("too-large", "something else"));

    const result = await sendRaw({ delivery: "queued" });

    expect(result).toEqual({ ok: false, code: "mail.too-large" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("returns mail.queue-failed for an unknown-job code whose message looks too large", async () => {
    enqueueJob.mockRejectedValue(
      payloadError(
        "unknown-job",
        "envelope is 70000 bytes, over the 65536 byte limit",
      ),
    );

    const result = await sendRaw({ delivery: "queued" });

    expect(result).toEqual({ ok: false, code: "mail.queue-failed" });
  });

  it("returns mail.queue-failed for a scope-mismatch code whose message looks like an unknown job", async () => {
    enqueueJob.mockRejectedValue(
      payloadError("scope-mismatch", "unknown job jobs.send-mail"),
    );

    const result = await sendRaw({ delivery: "queued" });

    expect(result).toEqual({ ok: false, code: "mail.queue-failed" });
  });

  it("delivers a too-large mail directly with delivery auto and does not warn", async () => {
    enqueueJob.mockRejectedValue(payloadError("too-large", "something else"));

    const result = await sendRaw({ delivery: "auto" });

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("sendEmail fallback warning", () => {
  it("logs reason unknown-job and no detail for an unknown-job refusal", async () => {
    enqueueJob.mockRejectedValue(
      payloadError("unknown-job", "internal-detail-text"),
    );

    await sendRaw({ delivery: "auto" });

    expect(warn).toHaveBeenCalledTimes(1);
    const fields = warn.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(fields.reason).toBe("unknown-job");
    expect(Object.keys(fields)).not.toContain("detail");
    expect(JSON.stringify(warn.mock.calls)).not.toContain(
      "internal-detail-text",
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain("ann@example.com");
  });

  it("logs reason refused and no detail for an options refusal", async () => {
    enqueueJob.mockRejectedValue(
      new runtime.JobOptionsError("internal-detail-text"),
    );

    await sendRaw({ delivery: "auto" });

    expect(warn).toHaveBeenCalledTimes(1);
    const fields = warn.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(fields.reason).toBe("refused");
    expect(Object.keys(fields)).not.toContain("detail");
    expect(JSON.stringify(warn.mock.calls)).not.toContain(
      "internal-detail-text",
    );
  });

  it("logs reason refused for a scope-mismatch refusal", async () => {
    enqueueJob.mockRejectedValue(
      payloadError("scope-mismatch", "internal-detail-text"),
    );

    await sendRaw({ delivery: "auto" });

    expect(warn.mock.calls[0]?.[1]).toMatchObject({ reason: "refused" });
  });
});

describe("sendEmail provider failure reporting", () => {
  it("reports one direct entry with mail.provider-failed after a provider failure", async () => {
    registry.jobRuntimes.splice(0, registry.jobRuntimes.length);
    sendMail.mockRejectedValue(new Error("connection refused"));

    const result = await sendRaw({ delivery: "auto" });

    expect(result).toEqual({ ok: false, code: "mail.provider-failed" });
    expect(observeMail).toHaveBeenCalledTimes(1);
    expect(observeMail.mock.calls[0]?.[0]).toMatchObject({
      delivery: "direct",
      error: "mail.provider-failed",
      to: "ann@example.com",
    });
  });

  it("reports one direct entry without an error after a successful delivery", async () => {
    registry.jobRuntimes.splice(0, registry.jobRuntimes.length);

    await sendRaw({ delivery: "auto" });

    expect(observeMail).toHaveBeenCalledTimes(1);
    expect(observeMail.mock.calls[0]?.[0]).toMatchObject({
      delivery: "direct",
      error: null,
    });
  });
});

const QUEUE_RELIANCE: ReadonlyArray<[string, Record<string, unknown>]> = [
  ["tx", { tx: { marker: "tx-1" } }],
  ["idempotencyKey", { idempotencyKey: "welcome-ann-1" }],
];

describe("sendEmail with delivery auto when the caller relies on the queue", () => {
  it.each(QUEUE_RELIANCE)(
    "fails with mail.queue-failed and never delivers directly when %s is passed and there is no job runtime",
    async (_name, reliance) => {
      registry.jobRuntimes.splice(0, registry.jobRuntimes.length);

      const result = await sendRaw({ delivery: "auto", ...reliance });

      expect(result).toEqual({ ok: false, code: "mail.queue-failed" });
      expect(sendMail).not.toHaveBeenCalled();
      expect(enqueueJob).not.toHaveBeenCalled();
    },
  );

  it.each(QUEUE_RELIANCE)(
    "fails with mail.queue-failed and never delivers directly when %s is passed and enqueueing throws JobOptionsError",
    async (_name, reliance) => {
      enqueueJob.mockRejectedValue(new runtime.JobOptionsError("bad options"));

      const result = await sendRaw({ delivery: "auto", ...reliance });

      expect(result).toEqual({ ok: false, code: "mail.queue-failed" });
      expect(sendMail).not.toHaveBeenCalled();
    },
  );

  it.each(QUEUE_RELIANCE)(
    "records the failure once as queued with mail.queue-failed when %s is passed and there is no job runtime",
    async (_name, reliance) => {
      registry.jobRuntimes.splice(0, registry.jobRuntimes.length);

      await sendRaw({ delivery: "auto", ...reliance });

      expect(observeMail).toHaveBeenCalledTimes(1);
      expect(observeMail.mock.calls[0]?.[0]).toMatchObject({
        delivery: "queued",
        error: "mail.queue-failed",
      });
    },
  );

  it("treats an unset delivery like auto and refuses the direct fallback for an idempotencyKey", async () => {
    registry.jobRuntimes.splice(0, registry.jobRuntimes.length);

    const result = await sendRaw({ idempotencyKey: "welcome-ann-2" });

    expect(result).toEqual({ ok: false, code: "mail.queue-failed" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("still delivers directly without tx and without idempotencyKey when there is no job runtime", async () => {
    registry.jobRuntimes.splice(0, registry.jobRuntimes.length);

    const result = await sendRaw({ delivery: "auto" });

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("still delivers directly without tx and without idempotencyKey when enqueueing throws JobOptionsError", async () => {
    enqueueJob.mockRejectedValue(new runtime.JobOptionsError("bad options"));

    const result = await sendRaw({ delivery: "auto" });

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("delivers a sensitive mail directly even with tx and idempotencyKey and queues nothing", async () => {
    registry.jobRuntimes.splice(0, registry.jobRuntimes.length);

    const result = await sendRaw({
      sensitive: true,
      tx: { marker: "tx-1" },
      idempotencyKey: "reset-ann-1",
    });

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(enqueueJob).not.toHaveBeenCalled();
  });
});
