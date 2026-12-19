// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const recordingSend = vi.hoisted(() => vi.fn());
const error = vi.hoisted(() => vi.fn());
const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: "acme" as string | undefined,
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
  logger: { info: vi.fn(), error, warn: vi.fn(), debug: vi.fn() },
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

const TIMEOUT_LINE = "[MAIL] Direct send timed out";

function trackSettled<T>(promise: Promise<T>) {
  const state: { settled: boolean; value: T | undefined } = {
    settled: false,
    value: undefined,
  };
  void promise.then((value) => {
    state.settled = true;
    state.value = value;
  });
  return state;
}

beforeEach(async () => {
  envMock.MAIL_PROVIDER = "acme";
  process.env.ACME_MAIL_API_KEY = "acme_key_1";
  recordingSend.mockReset();
  error.mockReset();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.resetModules();
  mail = await import("@/shared/lib/mail");
});

afterEach(() => {
  delete process.env.ACME_MAIL_API_KEY;
  vi.useRealTimers();
});

describe("a direct send to a transport that ignores the abort signal", () => {
  it("resolves with mail.provider-failed at 30 seconds without waiting for the transport", async () => {
    recordingSend.mockImplementation(() => new Promise(() => {}));

    const result = trackSettled(mail.sendEmail(DIRECT));
    await vi.advanceTimersByTimeAsync(30_000);

    expect(result.settled).toBe(true);
    expect(result.value).toEqual({ ok: false, code: "mail.provider-failed" });
    expect(recordingSend).toHaveBeenCalledTimes(1);
  });

  it("is still pending at 29 999 milliseconds", async () => {
    recordingSend.mockImplementation(() => new Promise(() => {}));

    const result = trackSettled(mail.sendEmail(DIRECT));
    await vi.advanceTimersByTimeAsync(29_999);

    expect(result.settled).toBe(false);
  });

  it("leaves no timer pending after the deadline fires", async () => {
    recordingSend.mockImplementation(() => new Promise(() => {}));

    const result = trackSettled(mail.sendEmail(DIRECT));
    await vi.advanceTimersByTimeAsync(30_000);

    expect(result.settled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("logs the timeout as an error without the raw recipient address", async () => {
    recordingSend.mockImplementation(() => new Promise(() => {}));

    const result = trackSettled(mail.sendEmail(DIRECT));
    await vi.advanceTimersByTimeAsync(30_000);

    expect(result.settled).toBe(true);
    const timeoutCalls = error.mock.calls.filter(
      ([message]) => message === TIMEOUT_LINE,
    );
    expect(timeoutCalls).toHaveLength(1);
    expect(JSON.stringify(timeoutCalls[0])).not.toContain("anna@example.com");
  });

  it("keeps the timeout result when the transport resolves after the deadline", async () => {
    recordingSend.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(() => resolve({ id: "late-1" }), 45_000),
        ),
    );

    const result = trackSettled(mail.sendEmail(DIRECT));
    await vi.advanceTimersByTimeAsync(30_000);

    expect(result.value).toEqual({ ok: false, code: "mail.provider-failed" });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(result.value).toEqual({ ok: false, code: "mail.provider-failed" });
  });
});

describe("a direct send that settles before the deadline", () => {
  it("returns the success result for a transport that resolves after 10 milliseconds", async () => {
    recordingSend.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(() => resolve({ id: "acme-10" }), 10),
        ),
    );

    const result = trackSettled(mail.sendEmail(DIRECT));
    await vi.advanceTimersByTimeAsync(10);

    expect(result.value).toEqual({ ok: true, queued: false, id: "acme-10" });
    expect(vi.getTimerCount()).toBe(0);
    expect(error).not.toHaveBeenCalled();
  });

  it("returns the success result for a transport that resolves at 29 999 milliseconds", async () => {
    recordingSend.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(() => resolve({ id: "acme-edge" }), 29_999),
        ),
    );

    const result = trackSettled(mail.sendEmail(DIRECT));
    await vi.advanceTimersByTimeAsync(29_999);

    expect(result.value).toEqual({ ok: true, queued: false, id: "acme-edge" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("maps a rejection after 10 milliseconds to mail.provider-failed without the timeout log", async () => {
    recordingSend.mockImplementation(
      () =>
        new Promise((_resolve, reject) =>
          setTimeout(() => reject(new Error("boom")), 10),
        ),
    );

    const result = trackSettled(mail.sendEmail(DIRECT));
    await vi.advanceTimersByTimeAsync(10);

    expect(result.value).toEqual({ ok: false, code: "mail.provider-failed" });
    expect(vi.getTimerCount()).toBe(0);
    expect(error).toHaveBeenCalledWith(
      "[MAIL] Failed to send email",
      expect.anything(),
    );
    expect(error).not.toHaveBeenCalledWith(TIMEOUT_LINE, expect.anything());
  });
});

describe("a queued delivery", () => {
  it("keeps waiting for the transport past 30 seconds and returns its result", async () => {
    let finish: (value: { id: string }) => void = () => {};
    recordingSend.mockImplementation(
      () =>
        new Promise<{ id: string }>((resolve) => {
          finish = resolve;
        }),
    );

    const outcome = trackSettled(
      mail.deliverQueuedMail(QUEUED, {
        organizationId: "org-1",
        jobId: "job-7",
        attempt: 1,
      }),
    );
    await vi.advanceTimersByTimeAsync(60_000);

    expect(outcome.settled).toBe(false);
    expect(error).not.toHaveBeenCalledWith(TIMEOUT_LINE, expect.anything());

    finish({ id: "acme-q" });
    await vi.advanceTimersByTimeAsync(0);

    expect(outcome.value).toEqual({ ok: true });
  });
});
