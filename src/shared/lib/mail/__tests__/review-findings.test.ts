// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const recordingSend = vi.hoisted(() => vi.fn());
const info = vi.hoisted(() => vi.fn());
const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: undefined as string | undefined,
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

vi.mock("@/shared/lib/logger", () => ({
  logger: { info, error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/server-registry.generated", () => ({
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailAttachmentSources: [],
  moduleMailTransports: [
    {
      module: "acme-mail",
      value: {
        id: "acme",
        detectFrom: "ACME_MAIL_API_KEY",
        send: recordingSend,
      },
    },
  ],
  mailTransportDescriptors: [
    {
      id: "acme",
      module: "acme-mail",
      enabled: true,
      detectFrom: "ACME_MAIL_API_KEY",
    },
  ],
  gatoConfig: {},
}));

type Mail = typeof import("@/shared/lib/mail");

let mail: Mail;

const DIRECT = {
  to: "anna@example.com",
  subject: "Hi",
  trustedHtml: "<p>Hi</p>",
  text: "Hi",
  delivery: "direct",
} as const;

const QUEUED = {
  to: "anna@example.com",
  subject: "Hi",
  html: "<p>x</p>",
  text: "x",
};

beforeEach(async () => {
  envMock.MAIL_PROVIDER = undefined;
  envMock.TARGET_ENV = "test";
  process.env.ACME_MAIL_API_KEY = "acme_key_1";
  recordingSend.mockReset();
  recordingSend.mockResolvedValue({ id: "acme-1" });
  info.mockReset();
  vi.resetModules();
  mail = await import("@/shared/lib/mail");
});

afterEach(() => {
  delete process.env.ACME_MAIL_API_KEY;
  vi.useRealTimers();
});

describe("detection reads the raw env when the parsed env lacks the variable", () => {
  it("sends a direct mail to the detected transport, not to console", async () => {
    const result = await mail.sendEmail(DIRECT);

    expect(result).toEqual({ ok: true, queued: false, id: "acme-1" });
    expect(recordingSend).toHaveBeenCalledTimes(1);
    expect(info).not.toHaveBeenCalled();
  });

  it("delivers a queued mail to the detected transport, not to console", async () => {
    const outcome = await mail.deliverQueuedMail(QUEUED, {
      organizationId: "org-1",
      jobId: "job-7",
      attempt: 1,
    });

    expect(outcome).toEqual({ ok: true });
    expect(recordingSend).toHaveBeenCalledTimes(1);
    expect(info).not.toHaveBeenCalled();
  });

  it("does not detect the transport when the raw variable is blank", async () => {
    process.env.ACME_MAIL_API_KEY = "  ";

    await mail.sendEmail(DIRECT);

    expect(recordingSend).not.toHaveBeenCalled();
  });
});

describe("the signal of a direct send", () => {
  it("stays open before 30 seconds and aborts at 30 seconds", async () => {
    envMock.MAIL_PROVIDER = "acme";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let signal: AbortSignal | undefined;
    recordingSend.mockImplementation(
      async (_message: unknown, context: { signal: AbortSignal }) => {
        signal = context.signal;
        await new Promise((resolve) => setTimeout(resolve, 120_000));
        return { id: "acme-1" };
      },
    );

    const pending = mail.sendEmail(DIRECT);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(120_000);
    await pending;
  });

  it("is not aborted by a timer on the queued path, which keeps the job signal", async () => {
    envMock.MAIL_PROVIDER = "acme";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const controller = new AbortController();
    let signal: AbortSignal | undefined;
    recordingSend.mockImplementation(
      async (_message: unknown, context: { signal: AbortSignal }) => {
        signal = context.signal;
        await new Promise((resolve) => setTimeout(resolve, 120_000));
        return { id: "acme-1" };
      },
    );

    const pending = mail.deliverQueuedMail(QUEUED, {
      organizationId: "org-1",
      jobId: "job-7",
      attempt: 1,
      signal: controller.signal,
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(signal).toBe(controller.signal);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(120_000);
    await pending;
  });
});

describe("the abort timer of a direct send", () => {
  it("is cleared after a successful send", async () => {
    envMock.MAIL_PROVIDER = "acme";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    await expect(mail.sendEmail(DIRECT)).resolves.toEqual({
      ok: true,
      queued: false,
      id: "acme-1",
    });

    expect(vi.getTimerCount()).toBe(0);
  });

  it("is cleared after a failed send", async () => {
    envMock.MAIL_PROVIDER = "acme";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    recordingSend.mockRejectedValue(new Error("boom"));

    await expect(mail.sendEmail(DIRECT)).resolves.toEqual({
      ok: false,
      code: "mail.provider-failed",
    });

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("selecting the transport fails", () => {
  it("returns mail.provider-failed instead of rejecting when the configured transport is not loaded", async () => {
    envMock.MAIL_PROVIDER = "ghost";

    await expect(mail.sendEmail(DIRECT)).resolves.toEqual({
      ok: false,
      code: "mail.provider-failed",
    });
    expect(recordingSend).not.toHaveBeenCalled();
  });
});
