// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));
const info = vi.hoisted(() => vi.fn());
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
const registry = vi.hoisted(() => ({
  moduleJobs: [] as unknown[],
  jobRuntimes: [] as unknown[],
}));

vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info, error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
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
type Testing = typeof import("@/shared/lib/mail/testing");
type Observe = typeof import("@/shared/lib/mail/observe");

let mail: Mail;
let testing: Testing;
let observe: Observe;

const ENTRY = {
  templateId: "test.greeting",
  props: { name: "Ann" },
  locale: "en",
  to: "ann@example.com",
  subject: "Hello Ann",
  html: "<p>Hello Ann</p>",
  text: "Hello Ann",
  delivery: "queued",
  sensitive: false,
  organizationId: "org-a",
  replyTo: null,
  error: null,
} as const;

describe("observeMail", () => {
  beforeEach(async () => {
    vi.resetModules();
    observe = await import("@/shared/lib/mail/observe");
    testing = await import("@/shared/lib/mail/testing");
  });

  it("hands the entry to an active capture unchanged", () => {
    const capture = testing.captureMail();

    observe.observeMail({ ...ENTRY });

    expect(capture.sent).toEqual([ENTRY]);
    capture.restore();
  });

  it("returns nothing and does not throw when no capture is active", () => {
    expect(observe.observeMail({ ...ENTRY })).toBeUndefined();
  });

  it("records every call in order", () => {
    const capture = testing.captureMail();

    observe.observeMail({ ...ENTRY, subject: "One" });
    observe.observeMail({ ...ENTRY, subject: "Two" });

    expect(capture.sent.map((entry) => entry.subject)).toEqual(["One", "Two"]);
    capture.restore();
  });
});

describe("sendEmail reports the decided mail once", () => {
  const observed = vi.fn();

  beforeEach(async () => {
    vi.resetModules();
    observed.mockReset();
    sendMail.mockReset();
    sendMail.mockResolvedValue({ messageId: "<smtp-1@example.com>" });
    envMock.MAIL_PROVIDER = undefined;
    registry.moduleJobs.splice(0);
    registry.jobRuntimes.splice(0);
    vi.doMock("@/shared/lib/mail/observe", () => ({ observeMail: observed }));
    mail = await import("@/shared/lib/mail");
  });

  afterEach(() => {
    vi.doUnmock("@/shared/lib/mail/observe");
  });

  function greeting() {
    return mail.defineEmail({
      id: "test.greeting",
      props: z.object({ name: z.string() }),
      subject: ({ props }) => `Hello ${props.name}`,
      render: ({ props }) => <p>Hello {props.name}</p>,
    });
  }

  it("reports one direct entry for a provider delivery", async () => {
    await mail.sendEmail({
      template: greeting(),
      to: "ann@example.com",
      props: { name: "Ann" },
      locale: "en",
      delivery: "direct",
    } as never);

    expect(observed).toHaveBeenCalledTimes(1);
    expect(observed.mock.calls[0]?.[0]).toMatchObject({
      delivery: "direct",
      subject: "Hello Ann",
      to: "ann@example.com",
    });
  });

  it("reports one console entry under the console provider", async () => {
    envMock.MAIL_PROVIDER = "console";

    await mail.sendEmail({
      template: greeting(),
      to: "ann@example.com",
      props: { name: "Ann" },
      locale: "en",
      delivery: "direct",
    } as never);

    expect(observed).toHaveBeenCalledTimes(1);
    expect(observed.mock.calls[0]?.[0]).toMatchObject({ delivery: "console" });
  });

  it("reports one queued entry for a queued mail", async () => {
    const jobsLib = await import("@/shared/lib/jobs");
    const jobsTesting = await import("@/shared/lib/jobs/testing");
    const payload = z.object({
      to: z.string(),
      subject: z.string(),
      html: z.string(),
      text: z.string(),
    });
    const modules = [
      {
        module: "jobs",
        value: {
          "jobs.send-mail": {
            scope: "organization",
            payload,
            run: () => undefined,
          },
          "jobs.send-system-mail": {
            scope: "system",
            payload,
            run: () => undefined,
          },
        },
      },
    ];
    const jobRegistry = jobsLib.createJobRegistry({
      jobs: modules as never,
      schedules: [],
    });
    registry.moduleJobs.push(...modules);
    registry.jobRuntimes.push(
      jobsTesting.createMemoryJobRuntime({ registry: jobRegistry }),
    );

    await mail.sendEmail({
      template: greeting(),
      to: "ann@example.com",
      props: { name: "Ann" },
      locale: "en",
      organizationId: "org-a",
    } as never);

    expect(observed).toHaveBeenCalledTimes(1);
    expect(observed.mock.calls[0]?.[0]).toMatchObject({
      delivery: "queued",
      organizationId: "org-a",
    });
  });
});
