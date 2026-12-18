// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const emailsSend = vi.hoisted(() => vi.fn());
const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));
const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: undefined as string | undefined,
  RESEND_API_KEY: undefined as string | undefined,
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

vi.mock("resend", () => ({
  Resend: class {
    emails = { send: emailsSend };
  },
}));
vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("@/shared/lib/logger", () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/server-registry.generated", async () => {
  const { mailTransport } = await import("../mail-transport");
  const entries = [{ module: "mail-resend", value: mailTransport }];
  const descriptors = [
    {
      id: mailTransport.id,
      module: "mail-resend",
      enabled: true,
      detectFrom: mailTransport.detectFrom,
    },
  ];
  return {
    moduleJobs: [],
    moduleSchedules: [],
    jobRuntimes: [],
    moduleMailAttachmentSources: [],
    moduleMailTransports: entries,
    mailTransportDescriptors: descriptors,
    gatoConfig: {},
  };
});

type Mail = typeof import("@/shared/lib/mail");

let mail: Mail;

const MESSAGE = {
  to: "jan@example.com",
  subject: "Hi",
  html: "<p>x</p>",
  text: "x",
};

beforeAll(async () => {
  mail = await import("@/shared/lib/mail");
});

beforeEach(() => {
  emailsSend.mockReset();
  emailsSend.mockResolvedValue({ data: { id: "re-1" }, error: null });
  sendMail.mockReset();
  sendMail.mockResolvedValue({ messageId: "smtp-1" });
  createTransport.mockClear();
  envMock.MAIL_PROVIDER = undefined;
  envMock.RESEND_API_KEY = "re_1";
  envMock.SMTP_URL = undefined;
  envMock.SMTP_HOST = undefined;
  vi.stubEnv("RESEND_API_KEY", "re_1");
});

describe("detecting the resend transport from RESEND_API_KEY", () => {
  it("sends a direct mail through Resend when only RESEND_API_KEY is set", async () => {
    const result = await mail.sendEmail({
      to: "jan@example.com",
      subject: "Hi",
      trustedHtml: "<p>Hi</p>",
      text: "Hi",
      delivery: "direct",
    });

    expect(result).toEqual({ ok: true, queued: false, id: "re-1" });
    expect(emailsSend).toHaveBeenCalledTimes(1);
    expect(createTransport).not.toHaveBeenCalled();
  });

  it("delivers a queued mail through Resend with the job id as the idempotency key", async () => {
    const outcome = await mail.deliverQueuedMail(MESSAGE, {
      organizationId: "org-1",
      jobId: "job-7",
      attempt: 1,
    });

    expect(outcome).toEqual({ ok: true });
    expect(emailsSend).toHaveBeenCalledTimes(1);
    expect(emailsSend.mock.calls[0]?.[0]).toStrictEqual({
      from: "Acme <noreply@example.com>",
      to: ["jan@example.com"],
      subject: "Hi",
      html: "<p>x</p>",
      text: "x",
      headers: { "Auto-Submitted": "auto-generated" },
    });
    expect(emailsSend.mock.calls[0]?.[1]).toStrictEqual({
      idempotencyKey: "job-7",
    });
  });

  it("prefers SMTP when SMTP_URL is also set", async () => {
    envMock.SMTP_URL = "smtp://localhost:1025";

    const result = await mail.sendEmail({
      to: "jan@example.com",
      subject: "Hi",
      trustedHtml: "<p>Hi</p>",
      text: "Hi",
      delivery: "direct",
    });

    expect(result).toEqual({ ok: true, queued: false, id: "smtp-1" });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(emailsSend).not.toHaveBeenCalled();
  });

  it("sends through Resend when MAIL_PROVIDER is resend", async () => {
    envMock.MAIL_PROVIDER = "resend";

    const outcome = await mail.deliverQueuedMail(MESSAGE, { jobId: "job-8" });

    expect(outcome).toEqual({ ok: true });
    expect(emailsSend).toHaveBeenCalledTimes(1);
  });

  it("does not reach Resend when MAIL_PROVIDER is console, even with the key set", async () => {
    envMock.MAIL_PROVIDER = "console";

    const outcome = await mail.deliverQueuedMail(MESSAGE, { jobId: "job-9" });

    expect(outcome).toEqual({ ok: true });
    expect(emailsSend).not.toHaveBeenCalled();
  });
});

describe("a Resend failure through deliverQueuedMail", () => {
  it("is a permanent refusal with the masked address when Resend answers 403", async () => {
    emailsSend.mockResolvedValue({
      data: null,
      error: {
        statusCode: 403,
        name: "invalid_from_address",
        message: "jan@example.com is not allowed",
      },
    });

    const outcome = await mail.deliverQueuedMail(MESSAGE, { jobId: "job-7" });

    expect(outcome).toEqual({
      ok: false,
      code: "mail.provider-failed",
      status: "403 invalid_from_address",
      reason: "ja*@example.com is not allowed",
    });
  });

  it("throws, so the job retries, when Resend answers 503", async () => {
    emailsSend.mockResolvedValue({
      data: null,
      error: {
        statusCode: 503,
        name: "service_unavailable",
        message: "upstream down for jan@example.com",
      },
    });

    await expect(
      mail.deliverQueuedMail(MESSAGE, { jobId: "job-7" }),
    ).rejects.toThrow(
      "mail provider failed (503 service_unavailable): upstream down for ja*@example.com",
    );
  });

  it("throws, so the job retries, when the Resend call fails on the network", async () => {
    emailsSend.mockRejectedValue(new TypeError("fetch failed"));

    await expect(
      mail.deliverQueuedMail(MESSAGE, { jobId: "job-7" }),
    ).rejects.toThrow("mail provider failed: fetch failed");
  });

  it("throws, so the job retries, when Resend answers 429", async () => {
    emailsSend.mockResolvedValue({
      data: null,
      error: {
        statusCode: 429,
        name: "rate_limit_exceeded",
        message: "slow down",
      },
    });

    await expect(
      mail.deliverQueuedMail(MESSAGE, { jobId: "job-7" }),
    ).rejects.toThrow(
      "mail provider failed (429 rate_limit_exceeded): slow down",
    );
  });
});
