// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";

const recordingSend = vi.hoisted(() => vi.fn());
const enqueueMail = vi.hoisted(() => vi.fn());
const record = vi.hoisted(() => vi.fn());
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

vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail: vi.fn() }) },
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: { organization: { findFirst: async () => ({ name: "Org A" }) } },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/shared/lib/mail/queue", () => ({ enqueueMail }));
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

function recorded() {
  return record.mock.calls.map((call) => call[1]);
}

beforeEach(async () => {
  envMock.MAIL_PROVIDER = "rec";
  recordingSend.mockReset();
  recordingSend.mockResolvedValue({ id: "rec-1" });
  enqueueMail.mockReset();
  enqueueMail.mockResolvedValue({ queued: true });
  record.mockReset();
  vi.resetModules();
  mail = await import("@/shared/lib/mail");
  testing = await import("@/shared/lib/mail/testing");
  installDevtoolsSink({ record }, vi.fn());
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("dev console mail entries name the transport", () => {
  it("records the transport id of a direct send", async () => {
    await sendRaw();

    expect(record).toHaveBeenCalledTimes(1);
    expect(record.mock.calls[0]?.[0]).toBe("devtools.mail");
    expect(recorded()[0]).toMatchObject({
      delivery: "direct",
      transport: "rec",
      error: null,
    });
  });

  it("records the transport id and the error code of a failed direct send", async () => {
    recordingSend.mockRejectedValue(new Error("boom"));

    await sendRaw();

    expect(recorded()).toHaveLength(1);
    expect(recorded()[0]).toMatchObject({
      delivery: "direct",
      transport: "rec",
      error: "mail.provider-failed",
    });
  });

  it("records a null transport for the console provider", async () => {
    envMock.MAIL_PROVIDER = "console";

    await sendRaw();

    expect(recordingSend).not.toHaveBeenCalled();
    expect(recorded()[0]).toMatchObject({
      delivery: "console",
      transport: null,
    });
  });

  it("records a null transport for a mail caught by captureMail", async () => {
    const capture = testing.captureMail();

    await sendRaw();
    capture.restore();

    expect(recordingSend).not.toHaveBeenCalled();
    expect(recorded()[0]).toMatchObject({
      delivery: "direct",
      transport: null,
    });
  });

  it("records a null transport for a queued mail", async () => {
    await sendRaw({ delivery: "queued" });

    expect(recordingSend).not.toHaveBeenCalled();
    expect(recorded()[0]).toMatchObject({
      delivery: "queued",
      transport: null,
    });
  });
});
