// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));
const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: undefined as string | undefined,
  SMTP_URL: "smtp://127.0.0.1:1025" as string | undefined,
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
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/server-registry.generated", () => ({
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
}));

type Runner = typeof import("../services/send-mail-job");
type Mail = typeof import("@/shared/lib/mail");
type Jobs = typeof import("@/shared/lib/jobs");

let runner: Runner;
let mail: Mail;
let jobs: Jobs;

function payload(senderName: string) {
  return {
    to: "ann@example.com",
    subject: "Hello Ann",
    html: "<p>x</p>",
    text: "x",
    senderName,
  };
}

beforeEach(async () => {
  sendMail.mockReset();
  sendMail.mockResolvedValue({ messageId: "<m1@example.com>" });
  vi.resetModules();
  runner = await import("../services/send-mail-job");
  mail = await import("@/shared/lib/mail");
  jobs = await import("@/shared/lib/jobs");
});

describe("queued mail sender name", () => {
  it.each([
    ["a carriage return", "Acme\rInc"],
    ["a line feed", "Acme\nInc"],
    ["a NUL character", "Acme\0Inc"],
    ["an opening angle bracket", "Acme<Inc"],
    ["a closing angle bracket", "Acme>"],
    ["a double quote", 'a"b'],
    ["an empty string", ""],
    ["a tab", "Acme\tInc"],
    ["a C0 control character", "Acme\x01Inc"],
    ["a DEL character", "Acme\x7fInc"],
    ["a next line character", "Acme\u0085Inc"],
    ["a line separator", "Acme Inc"],
    ["a paragraph separator", "Acme Inc"],
  ])("deliverQueuedMail refuses a name with %s", async (_l, name) => {
    const outcome = await mail.deliverQueuedMail(payload(name));

    expect(outcome).toEqual({ ok: false, code: "mail.invalid-header" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it.each([
    ["a carriage return", "Acme\rInc"],
    ["a line feed", "Acme\nInc"],
    ["a NUL character", "Acme\0Inc"],
    ["a closing angle bracket", "Acme>"],
    ["a double quote", 'a"b'],
    ["a tab", "Acme\tInc"],
    ["a C0 control character", "Acme\x01Inc"],
    ["a DEL character", "Acme\x7fInc"],
    ["a next line character", "Acme\u0085Inc"],
    ["a line separator", "Acme Inc"],
    ["a paragraph separator", "Acme Inc"],
  ])(
    "runSendMail throws a non-retryable JobFailure for a name with %s",
    async (_l, name) => {
      const thrown = await runner.runSendMail(payload(name)).then(
        () => undefined,
        (error: unknown) => error,
      );

      expect(thrown).toBeInstanceOf(jobs.JobFailure);
      expect((thrown as InstanceType<Jobs["JobFailure"]>).retryable).toBe(
        false,
      );
      expect((thrown as Error).message).toBe(
        "queued mail refused: mail.invalid-header",
      );
      expect(sendMail).not.toHaveBeenCalled();
    },
  );

  it("sends with the sender name replacing the display name and keeping the address", async () => {
    await runner.runSendMail(payload("Acme Sp. z o.o."));

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0]?.[0].from).toEqual({
      name: "Acme Sp. z o.o.",
      address: "noreply@example.com",
    });
  });
});
