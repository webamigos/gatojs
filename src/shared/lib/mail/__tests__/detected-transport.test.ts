// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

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
  ACME_MAIL_API_KEY: "acme_key_1",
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

beforeEach(async () => {
  recordingSend.mockReset();
  recordingSend.mockResolvedValue({ id: "acme-1" });
  info.mockReset();
  vi.resetModules();
  mail = await import("@/shared/lib/mail");
});

describe("a module transport detected from its env variable", () => {
  it("receives a direct send when MAIL_PROVIDER is unset", async () => {
    const result = await mail.sendEmail({
      to: "anna@example.com",
      subject: "Hi",
      trustedHtml: "<p>Hi</p>",
      text: "Hi",
      delivery: "direct",
    });

    expect(result).toEqual({ ok: true, queued: false, id: "acme-1" });
    expect(recordingSend).toHaveBeenCalledTimes(1);
    expect(info).not.toHaveBeenCalled();
  });

  it("receives a queued delivery when MAIL_PROVIDER is unset", async () => {
    const outcome = await mail.deliverQueuedMail(
      { to: "anna@example.com", subject: "Hi", html: "<p>x</p>", text: "x" },
      { organizationId: "org-1", jobId: "job-7", attempt: 1 },
    );

    expect(outcome).toEqual({ ok: true });
    expect(recordingSend).toHaveBeenCalledTimes(1);
    expect(recordingSend.mock.calls[0]?.[1]).toMatchObject({
      delivery: "queued",
      idempotencyKey: "job-7",
    });
    expect(info).not.toHaveBeenCalled();
  });
});
