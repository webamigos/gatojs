// @vitest-environment node
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { deliverQueuedMail, sendEmail } from "@/shared/lib/mail";
import { captureLogs, type LogCapture } from "@/test/logs";
import { createSesTransport } from "../services/ses-transport";

vi.hoisted(() => {
  process.env.AWS_SECRET_ACCESS_KEY = "wJalr-secret";
});

const clientSend = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<{ MessageId?: string }>>(),
);
const registry = vi.hoisted(() => ({
  transports: [] as { module: string; value: unknown }[],
}));
const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: "ses" as string | undefined,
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

vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/server-registry.generated", () => ({
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailAttachmentSources: [],
  get moduleMailTransports() {
    return registry.transports;
  },
  mailTransportDescriptors: [{ id: "ses", module: "mail-ses", enabled: true }],
  gatoConfig: {},
}));

const MESSAGE = {
  to: "jan@example.com",
  subject: "Hi",
  html: "<p>x</p>",
  text: "x",
};

const JOB = { organizationId: "org-1", jobId: "job-7", attempt: 1 };

function sesError(name: string, message: string): Error {
  return Object.assign(new Error(message), { name });
}

let logs: LogCapture;

beforeEach(() => {
  clientSend.mockReset();
  clientSend.mockResolvedValue({ MessageId: "0100-abc" });
  registry.transports = [
    {
      module: "mail-ses",
      value: createSesTransport({
        client: async () => ({ send: clientSend }),
        settings: () => ({ configurationSet: undefined }),
      }),
    },
  ];
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

afterAll(() => {
  delete process.env.AWS_SECRET_ACCESS_KEY;
});

describe("the SES transport on the queued path", () => {
  it("resolves ok when SES accepts the mail", async () => {
    await expect(deliverQueuedMail(MESSAGE, JOB)).resolves.toEqual({
      ok: true,
    });
    expect(clientSend).toHaveBeenCalledTimes(1);
  });

  it("turns a MessageRejected refusal into a permanent outcome with a masked reason", async () => {
    clientSend.mockRejectedValue(
      sesError(
        "MessageRejected",
        "Email address is not verified. jan@example.com",
      ),
    );

    await expect(deliverQueuedMail(MESSAGE, JOB)).resolves.toEqual({
      ok: false,
      code: "mail.provider-failed",
      status: "MessageRejected",
      reason: "Email address is not verified. ja*@example.com",
    });
  });

  it("rejects a throttling error so the job retries", async () => {
    clientSend.mockRejectedValue(
      sesError("TooManyRequestsException", "Maximum sending rate exceeded."),
    );

    await expect(deliverQueuedMail(MESSAGE, JOB)).rejects.toThrow(
      "Maximum sending rate exceeded.",
    );
  });
});

describe("the SES transport on the direct path", () => {
  it("never logs the value of AWS_SECRET_ACCESS_KEY from a failure", async () => {
    clientSend.mockRejectedValue(
      sesError(
        "UnrecognizedClientException",
        "The security token included in the request is invalid: wJalr-secret",
      ),
    );

    const result = await sendEmail({
      to: "jan@example.com",
      subject: "Hi",
      trustedHtml: "<p>Hi</p>",
      text: "Hi",
      delivery: "direct",
    });

    expect(result).toEqual({ ok: false, code: "mail.provider-failed" });
    const failure = logs.records.find(
      (record) => record.message === "[MAIL] Failed to send email",
    );
    expect(failure).toBeDefined();
    expect(String(failure?.attributes.err)).toContain(
      "The security token included in the request is invalid",
    );
    expect(JSON.stringify(logs.records)).not.toContain("wJalr-secret");
  });
});
