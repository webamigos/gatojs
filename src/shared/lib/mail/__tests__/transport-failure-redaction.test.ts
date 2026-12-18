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
import { captureLogs, type LogCapture } from "@/test/logs";

vi.hoisted(() => {
  process.env.ACME_MAIL_API_KEY = "key_live_123";
});

const recordingSend = vi.hoisted(() => vi.fn());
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

let logs: LogCapture;

beforeEach(() => {
  recordingSend.mockReset();
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

afterAll(() => {
  delete process.env.ACME_MAIL_API_KEY;
});

describe("a transport failure carrying a module secret", () => {
  it("never logs the value of a *_API_KEY variable", async () => {
    recordingSend.mockRejectedValue(
      new Error("401 invalid key key_live_123 for anna@example.com"),
    );
    const { sendEmail } = await import("@/shared/lib/mail");

    const result = await sendEmail({
      to: "anna@example.com",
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
    expect(String(failure?.attributes.err)).toContain("401 invalid key");
    expect(String(failure?.attributes.err)).not.toContain("key_live_123");
    expect(JSON.stringify(logs.records)).not.toContain("key_live_123");
    expect(JSON.stringify(logs.records)).not.toContain("anna@example.com");
  });
});
