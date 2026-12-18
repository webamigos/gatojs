// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));
const info = vi.hoisted(() => vi.fn());
const error = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
const debug = vi.hoisted(() => vi.fn());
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
  logger: { info, error, warn, debug },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/shared/lib/mail/organization-branding", () => ({
  loadOrganizationName: vi.fn(async () => "Acme"),
}));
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
type JobsLib = typeof import("@/shared/lib/jobs");
type JobsTesting = typeof import("@/shared/lib/jobs/testing");
type MemoryRuntime = ReturnType<JobsTesting["createMemoryJobRuntime"]>;
type Scope = typeof import("@/shared/lib/tenant-scope/organization-scope");

let mail: Mail;
let testing: Testing;
let jobsLib: JobsLib;
let scope: Scope;
let runtime: MemoryRuntime | null;
let handler: ReturnType<typeof vi.fn>;
let active: ReturnType<Testing["captureMail"]> | null;

const ENVELOPE_LIMIT = 65536;

function mailPayload() {
  return z.object({
    to: z.string(),
    subject: z.string(),
    html: z.string(),
    text: z.string(),
    templateId: z.string().optional(),
  });
}

async function installMemoryRuntime(
  options: { declareJobs?: boolean } = {},
): Promise<void> {
  const declareJobs = options.declareJobs ?? true;
  const jobs = declareJobs
    ? {
        "jobs.send-mail": {
          scope: "organization",
          payload: mailPayload(),
          run: handler,
        },
        "jobs.send-system-mail": {
          scope: "system",
          payload: mailPayload(),
          run: handler,
        },
      }
    : {};
  const modules = [{ module: "jobs", value: jobs }];
  const jobRegistry = jobsLib.createJobRegistry({
    jobs: modules as never,
    schedules: [],
  });
  const memory = (
    await import("@/shared/lib/jobs/testing")
  ).createMemoryJobRuntime({ registry: jobRegistry });
  runtime = memory;
  registry.moduleJobs.splice(0, registry.moduleJobs.length, ...modules);
  const outboxLike = {
    via: "outbox" as const,
    enqueue: async (
      entry: Parameters<MemoryRuntime["enqueue"]>[0],
      options: Parameters<MemoryRuntime["enqueue"]>[1],
    ) => {
      const bytes = Buffer.byteLength(JSON.stringify(entry.envelope), "utf8");
      if (bytes > ENVELOPE_LIMIT) {
        throw new jobsLib.JobPayloadError(
          `job ${entry.job} envelope is ${bytes} bytes, over the ${ENVELOPE_LIMIT} byte limit`,
          "too-large",
        );
      }
      if (
        entry.organizationId === null &&
        scope.currentOrganizationScope() !== undefined
      ) {
        throw new jobsLib.JobOptionsError(
          `system job ${entry.job} cannot be enqueued inside an organization scope`,
        );
      }
      return memory.enqueue(entry, options);
    },
  };
  registry.jobRuntimes.splice(0, registry.jobRuntimes.length, outboxLike);
}

function installNoRuntime(): void {
  runtime = null;
  registry.moduleJobs.splice(0, registry.moduleJobs.length);
  registry.jobRuntimes.splice(0, registry.jobRuntimes.length);
}

function templates() {
  const greeting = mail.defineEmail({
    id: "test.greeting",
    props: z.object({ name: z.string() }),
    subject: ({ props }) => `Hello ${props.name}`,
    render: ({ props }) => <p>Hello {props.name}</p>,
  });
  const secret = mail.defineEmail({
    id: "test.secret",
    props: z.object({}),
    subject: () => "Secret",
    render: () => <p>Secret link</p>,
    sensitive: true,
  });
  return { greeting, secret };
}

let fixtures: ReturnType<typeof templates>;

const entries = () => runtime?.entries ?? [];
const payloadOf = (index: number) =>
  JSON.parse(JSON.stringify(entries()[index]?.envelope.payload));

function sendGreeting(
  extra: Record<string, unknown> = {},
  to = "ann@example.com",
) {
  return mail.sendEmail({
    template: fixtures.greeting,
    to,
    props: { name: "Ann" },
    locale: "en",
    ...extra,
  } as never);
}

function sendBig(extra: Record<string, unknown> = {}) {
  return mail.sendEmail({
    subject: "Big",
    trustedHtml: `<p>${"a".repeat(70_000)}</p>`,
    to: "ann@example.com",
    ...extra,
  } as never);
}

beforeEach(async () => {
  envMock.MAIL_PROVIDER = undefined;
  envMock.SMTP_URL = "smtp://127.0.0.1:1025";
  envMock.SMTP_HOST = undefined;
  envMock.TARGET_ENV = "test";
  sendMail.mockReset();
  sendMail.mockResolvedValue({ messageId: "<smtp-1@example.com>" });
  info.mockReset();
  error.mockReset();
  warn.mockReset();
  vi.resetModules();
  handler = vi.fn();
  active = null;
  mail = await import("@/shared/lib/mail");
  testing = await import("@/shared/lib/mail/testing");
  jobsLib = await import("@/shared/lib/jobs");
  scope = await import("@/shared/lib/tenant-scope/organization-scope");
  fixtures = templates();
  await installMemoryRuntime();
});

afterEach(() => {
  active?.restore();
});

describe("sendEmail queued delivery", () => {
  it("queues the rendered message on the organization job and does not call the provider", async () => {
    const result = await sendGreeting({
      delivery: "queued",
      organizationId: "org-a",
      idempotencyKey: "invoice-42",
    });

    expect(result).toEqual({ ok: true, queued: true, id: null });
    expect(entries()).toHaveLength(1);
    expect(entries()[0]).toMatchObject({
      job: "jobs.send-mail",
      organizationId: "org-a",
    });
    expect(entries()[0]?.envelope.organizationId).toBe("org-a");
    expect(payloadOf(0)).toMatchObject({
      to: "ann@example.com",
      subject: "Hello Ann",
      templateId: "test.greeting",
    });
    expect(payloadOf(0).html).toContain("Hello Ann");
    expect(payloadOf(0).text).toContain("Hello Ann");
    expect(Object.keys(payloadOf(0)).sort()).toEqual([
      "html",
      "subject",
      "templateId",
      "text",
      "to",
    ]);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("hands the job key to the runtime as a hash scoped to the job", async () => {
    await sendGreeting({
      delivery: "queued",
      organizationId: "org-a",
      idempotencyKey: "invoice-42",
    });

    expect(entries()[0]?.keyHash).toMatch(/^jobs\.send-mail-[0-9a-f]{40}$/);
  });

  it("queues without a key when no idempotencyKey is given", async () => {
    await sendGreeting({ delivery: "queued", organizationId: "org-a" });

    expect(entries()[0]?.keyHash).toBeNull();
  });

  it("uses the system job and no organization when organizationId is absent", async () => {
    const result = await sendGreeting({ delivery: "queued" });

    expect(result).toEqual({ ok: true, queued: true, id: null });
    expect(entries()).toHaveLength(1);
    expect(entries()[0]).toMatchObject({
      job: "jobs.send-system-mail",
      organizationId: null,
    });
    expect(entries()[0]?.envelope.organizationId).toBeNull();
  });

  it("queues by default when jobs are available and the mail is not sensitive", async () => {
    const result = await sendGreeting({ organizationId: "org-a" });

    expect(result).toEqual({ ok: true, queued: true, id: null });
    expect(entries()).toHaveLength(1);
    expect(entries()[0]?.job).toBe("jobs.send-mail");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("queues with delivery auto exactly as the default does", async () => {
    const result = await sendGreeting({
      delivery: "auto",
      organizationId: "org-a",
    });

    expect(result).toEqual({ ok: true, queued: true, id: null });
    expect(entries()).toHaveLength(1);
  });

  it("delivers directly with delivery direct even when jobs are available", async () => {
    const result = await sendGreeting({
      delivery: "direct",
      organizationId: "org-a",
    });

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    expect(entries()).toEqual([]);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("runs the job handler with the queued payload when the runtime drains", async () => {
    await sendGreeting({ delivery: "queued", organizationId: "org-a" });
    const runs = await runtime!.drain();

    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      job: "jobs.send-mail",
      status: "completed",
    });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0]?.[0]).toMatchObject({
      to: "ann@example.com",
      subject: "Hello Ann",
    });
  });

  it("scopes one entry per idempotency key", async () => {
    const first = await sendGreeting({
      delivery: "queued",
      organizationId: "org-a",
      idempotencyKey: "invoice-42",
    });
    const second = await sendGreeting({
      delivery: "queued",
      organizationId: "org-a",
      idempotencyKey: "invoice-42",
    });

    expect(first).toEqual({ ok: true, queued: true, id: null });
    expect(second).toEqual({ ok: true, queued: true, id: null });
    expect(entries()).toHaveLength(1);
  });

  it("queues twice for different idempotency keys", async () => {
    await sendGreeting({
      delivery: "queued",
      organizationId: "org-a",
      idempotencyKey: "invoice-42",
    });
    await sendGreeting({
      delivery: "queued",
      organizationId: "org-a",
      idempotencyKey: "invoice-43",
    });

    expect(entries()).toHaveLength(2);
  });

  it("queues twice for the same idempotency key in different organizations", async () => {
    await sendGreeting({
      delivery: "queued",
      organizationId: "org-a",
      idempotencyKey: "invoice-42",
    });
    await sendGreeting({
      delivery: "queued",
      organizationId: "org-b",
      idempotencyKey: "invoice-42",
    });

    expect(entries()).toHaveLength(2);
    expect(entries()[1]?.organizationId).toBe("org-b");
  });

  it("queues the raw message with a null template id", async () => {
    const result = await mail.sendEmail({
      subject: "Raw",
      trustedHtml: "<p>Raw body</p>",
      to: "ann@example.com",
      delivery: "queued",
      organizationId: "org-a",
    } as never);

    expect(result).toEqual({ ok: true, queued: true, id: null });
    expect(payloadOf(0)).toMatchObject({
      subject: "Raw",
      to: "ann@example.com",
    });
    expect(payloadOf(0).templateId ?? null).toBeNull();
  });
});

describe("sendEmail falls back to direct delivery", () => {
  it("delivers directly with delivery auto when there is no jobs runtime", async () => {
    installNoRuntime();

    const result = await sendGreeting({ organizationId: "org-a" });

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0]?.[0]).toMatchObject({
      to: "ann@example.com",
      subject: "Hello Ann",
    });
  });

  it("delivers directly and warns once when the jobs module does not know the mail job", async () => {
    await installMemoryRuntime({ declareJobs: false });

    const result = await sendGreeting({ organizationId: "org-a" });

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    expect(sendMail).toHaveBeenCalledTimes(1);
    const fallbackWarnings = warn.mock.calls.filter(
      ([line]) => line === "[MAIL] queued delivery refused, sending directly",
    );
    expect(fallbackWarnings).toHaveLength(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("ann@example.com");
  });

  it("fails with mail.queue-failed when queued and jobs are unavailable, without sending", async () => {
    installNoRuntime();

    const result = await sendGreeting({
      delivery: "queued",
      organizationId: "org-a",
    });

    expect(result).toEqual({ ok: false, code: "mail.queue-failed" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("fails with mail.queue-failed when queued and the jobs module does not know the mail job", async () => {
    await installMemoryRuntime({ declareJobs: false });

    const result = await sendGreeting({
      delivery: "queued",
      organizationId: "org-a",
    });

    expect(result).toEqual({ ok: false, code: "mail.queue-failed" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("logs the queue failure with the organization id when the mail has one", async () => {
    vi.spyOn(runtime!, "enqueue").mockRejectedValue(new Error("redis down"));

    const result = await sendGreeting({
      delivery: "queued",
      organizationId: "org-a",
    });

    expect(result).toEqual({ ok: false, code: "mail.queue-failed" });
    expect(error).toHaveBeenCalledWith("[MAIL] Failed to queue email", {
      toMasked: "an*@example.com",
      templateId: "test.greeting",
      organizationId: "org-a",
      err: "Error",
    });
  });

  it("logs the queue failure without an organization id key when the mail has none", async () => {
    vi.spyOn(runtime!, "enqueue").mockRejectedValue(new Error("redis down"));

    await sendGreeting({ delivery: "queued" });

    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[1]).toEqual({
      toMasked: "an*@example.com",
      templateId: "test.greeting",
      err: "Error",
    });
  });

  it("delivers a 70,000 byte message directly with delivery auto", async () => {
    const result = await sendBig({ organizationId: "org-a" });

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    expect(entries()).toEqual([]);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("fails with mail.too-large for a 70,000 byte message when queued, without sending", async () => {
    const result = await sendBig({
      delivery: "queued",
      organizationId: "org-a",
    });

    expect(result).toEqual({ ok: false, code: "mail.too-large" });
    expect(entries()).toEqual([]);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("queues a small message in the same setup", async () => {
    const result = await mail.sendEmail({
      subject: "Small",
      trustedHtml: "<p>small</p>",
      to: "ann@example.com",
      delivery: "queued",
      organizationId: "org-a",
    } as never);

    expect(result).toEqual({ ok: true, queued: true, id: null });
  });

  it("delivers directly and warns inside an organization scope without organizationId when auto", async () => {
    const result = await scope.runInOrganizationScope("org-a", () =>
      sendGreeting(),
    );

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    expect(entries()).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("fails with mail.queue-failed inside an organization scope without organizationId when queued", async () => {
    const result = await scope.runInOrganizationScope("org-a", () =>
      sendGreeting({ delivery: "queued" }),
    );

    expect(result).toEqual({ ok: false, code: "mail.queue-failed" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("queues inside an organization scope when organizationId is given", async () => {
    const result = await scope.runInOrganizationScope("org-a", () =>
      sendGreeting({ organizationId: "org-a" }),
    );

    expect(result).toEqual({ ok: true, queued: true, id: null });
    expect(entries()[0]?.organizationId).toBe("org-a");
  });
});

describe("sendEmail sensitive mail", () => {
  it("delivers a sensitive template directly with delivery auto and leaves the queue empty", async () => {
    const result = await mail.sendEmail({
      template: fixtures.secret,
      to: "ann@example.com",
      props: {},
      organizationId: "org-a",
    } as never);

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    expect(entries()).toEqual([]);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("delivers directly when the call says sensitive for a plain template", async () => {
    const result = await sendGreeting({
      sensitive: true,
      organizationId: "org-a",
    });

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    expect(entries()).toEqual([]);
  });

  it("rejects delivery queued for a sensitive template with MailOptionsError and queues nothing", async () => {
    await expect(
      mail.sendEmail({
        template: fixtures.secret,
        to: "ann@example.com",
        props: {},
        delivery: "queued",
        organizationId: "org-a",
      } as never),
    ).rejects.toBeInstanceOf(mail.MailOptionsError);

    expect(entries()).toEqual([]);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("rejects delivery queued when the call says sensitive", async () => {
    await expect(
      sendGreeting({
        delivery: "queued",
        sensitive: true,
        organizationId: "org-a",
      }),
    ).rejects.toBeInstanceOf(mail.MailOptionsError);

    expect(entries()).toEqual([]);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("rejects delivery queued for a sensitive template under captureMail and records nothing", async () => {
    active = testing.captureMail();

    await expect(
      mail.sendEmail({
        template: fixtures.secret,
        to: "ann@example.com",
        props: {},
        delivery: "queued",
      } as never),
    ).rejects.toBeInstanceOf(mail.MailOptionsError);

    expect(active.sent).toEqual([]);
    expect(entries()).toEqual([]);
  });
});

describe("sendEmail input validation before queueing", () => {
  it("rejects an invalid recipient without queueing", async () => {
    const result = await sendGreeting(
      { delivery: "queued", organizationId: "org-a" },
      "not-an-address",
    );

    expect(result).toEqual({ ok: false, code: "mail.invalid-recipient" });
    expect(entries()).toEqual([]);
  });
});

describe("captureMail with queued delivery", () => {
  it("records one queued entry, enqueues for real and stays at one entry after drain", async () => {
    active = testing.captureMail();

    const result = await sendGreeting({ organizationId: "org-a" });

    expect(result).toEqual({ ok: true, queued: true, id: null });
    expect(active.sent).toHaveLength(1);
    expect(active.sent[0]).toMatchObject({
      delivery: "queued",
      organizationId: "org-a",
      subject: "Hello Ann",
      templateId: "test.greeting",
      to: "ann@example.com",
      error: null,
    });
    expect(entries()).toHaveLength(1);
    expect(entries()[0]?.job).toBe("jobs.send-mail");

    await runtime!.drain();

    expect(active.sent).toHaveLength(1);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("records delivery direct and queued false when there is no jobs runtime", async () => {
    installNoRuntime();
    active = testing.captureMail();

    const result = await sendGreeting();

    expect(result).toEqual({ ok: true, queued: false, id: null });
    expect(active.sent).toHaveLength(1);
    expect(active.sent[0]?.delivery).toBe("direct");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("fails queued delivery without a jobs runtime and records the error", async () => {
    installNoRuntime();
    active = testing.captureMail();

    const result = await sendGreeting({ delivery: "queued" });

    expect(result).toEqual({ ok: false, code: "mail.queue-failed" });
    expect(active.sent).toHaveLength(1);
    expect(active.sent[0]).toMatchObject({
      delivery: "queued",
      error: "mail.queue-failed",
    });
  });

  it("records delivery console for a direct send under the console provider", async () => {
    envMock.MAIL_PROVIDER = "console";
    active = testing.captureMail();

    const result = await sendGreeting({ delivery: "direct" });

    expect(result).toEqual({ ok: true, queued: false, id: null });
    expect(active.sent).toHaveLength(1);
    expect(active.sent[0]?.delivery).toBe("console");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("records delivery direct for a direct send under a real provider", async () => {
    active = testing.captureMail();

    await sendGreeting({ delivery: "direct" });

    expect(active.sent[0]?.delivery).toBe("direct");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("applies a simulated failure to direct delivery only", async () => {
    active = testing.captureMail({ fail: "mail.provider-failed" });

    const queued = await sendGreeting({ organizationId: "org-a" });
    const direct = await sendGreeting({
      delivery: "direct",
      organizationId: "org-a",
    });

    expect(queued).toEqual({ ok: true, queued: true, id: null });
    expect(direct).toEqual({ ok: false, code: "mail.provider-failed" });
    expect(active.sent).toHaveLength(2);
    expect(active.sent[0]).toMatchObject({ delivery: "queued", error: null });
    expect(active.sent[1]).toMatchObject({
      delivery: "direct",
      error: "mail.provider-failed",
    });
    expect(entries()).toHaveLength(1);
  });

  it("records a sensitive mail as direct and queues nothing", async () => {
    active = testing.captureMail();

    const result = await mail.sendEmail({
      template: fixtures.secret,
      to: "ann@example.com",
      props: {},
    } as never);

    expect(result).toEqual({ ok: true, queued: false, id: null });
    expect(active.sent[0]).toMatchObject({
      delivery: "direct",
      sensitive: true,
    });
    expect(entries()).toEqual([]);
  });

  it("records the organization of a queued entry as null when none is given", async () => {
    active = testing.captureMail();

    await sendGreeting({ delivery: "queued" });

    expect(active.sent[0]).toMatchObject({
      delivery: "queued",
      organizationId: null,
    });
    expect(entries()[0]?.job).toBe("jobs.send-system-mail");
  });

  it("records the organization of a direct entry", async () => {
    active = testing.captureMail();

    await sendGreeting({ delivery: "direct", organizationId: "org-b" });

    expect(active.sent[0]).toMatchObject({
      delivery: "direct",
      organizationId: "org-b",
    });
  });
});

describe("sendEmail option validation", () => {
  it.each([
    ["an unknown delivery mode", { delivery: "fast" }],
    ["an empty organizationId", { organizationId: "" }],
    ["a numeric organizationId", { organizationId: 123 }],
  ])(
    "rejects %s with MailOptionsError and sends nothing",
    async (_label, extra) => {
      await expect(sendGreeting(extra)).rejects.toBeInstanceOf(
        mail.MailOptionsError,
      );

      expect(entries()).toEqual([]);
      expect(sendMail).not.toHaveBeenCalled();
    },
  );
});

describe("sendEmail organization scope binding", () => {
  it.each(["auto", "queued", "direct"])(
    "rejects an organizationId other than the active scope with delivery %s and sends nothing",
    async (delivery) => {
      const attempt = scope.runInOrganizationScope("org-a", () =>
        sendGreeting({ organizationId: "org-b", delivery }),
      );

      await expect(attempt).rejects.toBeInstanceOf(mail.MailOptionsError);
      await expect(attempt).rejects.toThrow(/organization/i);
      expect(entries()).toEqual([]);
      expect(sendMail).not.toHaveBeenCalled();
    },
  );

  it("records nothing under captureMail when the organizationId leaves the active scope", async () => {
    active = testing.captureMail();

    await expect(
      scope.runInOrganizationScope("org-a", () =>
        sendGreeting({ organizationId: "org-b" }),
      ),
    ).rejects.toBeInstanceOf(mail.MailOptionsError);

    expect(active.sent).toEqual([]);
    expect(entries()).toEqual([]);
  });

  it("queues for the active organization when organizationId matches the scope", async () => {
    const result = await scope.runInOrganizationScope("org-a", () =>
      sendGreeting({ organizationId: "org-a", delivery: "queued" }),
    );

    expect(result).toEqual({ ok: true, queued: true, id: null });
    expect(entries()).toHaveLength(1);
    expect(entries()[0]?.organizationId).toBe("org-a");
  });

  it("queues for any organization outside an organization scope", async () => {
    const result = await sendGreeting({
      organizationId: "org-b",
      delivery: "queued",
    });

    expect(result).toEqual({ ok: true, queued: true, id: null });
    expect(entries()[0]?.organizationId).toBe("org-b");
  });
});

describe("captureMail delivery labels", () => {
  it("records delivery direct for an implicit console provider", async () => {
    envMock.SMTP_URL = undefined;
    envMock.MAIL_PROVIDER = undefined;
    active = testing.captureMail();

    await sendGreeting({ delivery: "direct" });

    expect(active.sent[0]?.delivery).toBe("direct");
  });

  it("records the simulated provider failure on a direct entry", async () => {
    active = testing.captureMail({ fail: "mail.provider-failed" });

    const result = await sendGreeting({ delivery: "direct" });

    expect(result).toEqual({ ok: false, code: "mail.provider-failed" });
    expect(active.sent).toHaveLength(1);
    expect(active.sent[0]).toMatchObject({
      delivery: "direct",
      error: "mail.provider-failed",
    });
  });
});

describe("mail error codes for queued delivery", () => {
  it("lists the queue error codes with their message keys", () => {
    expect(mail.MAIL_ERROR_CODES).toEqual(
      expect.arrayContaining(["mail.queue-failed", "mail.too-large"]),
    );
    expect(mail.MAIL_ERROR_MESSAGE_KEYS["mail.queue-failed"]).toBe(
      "mail.errors.queue-failed",
    );
    expect(mail.MAIL_ERROR_MESSAGE_KEYS["mail.too-large"]).toBe(
      "mail.errors.too-large",
    );
  });

  it("has non-empty en and pl messages under those keys", async () => {
    const en = (await import("@/app/messages/en.json")).default as {
      mail: { errors: Record<string, string> };
    };
    const pl = (await import("@/app/messages/pl.json")).default as {
      mail: { errors: Record<string, string> };
    };

    for (const key of ["queue-failed", "too-large"]) {
      expect(en.mail.errors[key]).toMatch(/\S/);
      expect(pl.mail.errors[key]).toMatch(/\S/);
    }
    expect(en.mail.errors["queue-failed"]).not.toBe(
      pl.mail.errors["queue-failed"],
    );
  });
});

describe("deliverQueuedMail through the console provider", () => {
  const queuedLine = "[MAIL] mail provider is console, queued email not sent";
  const message = {
    to: "ann@example.com",
    subject: "Hi",
    html: "<p>Hi</p>",
    text: "Hi",
    templateId: "t.x",
  };

  it("omits the subject in TARGET_ENV=production", async () => {
    envMock.MAIL_PROVIDER = "console";
    envMock.TARGET_ENV = "production";

    const outcome = await mail.deliverQueuedMail(message);

    expect(outcome).toEqual({ ok: true });
    expect(info).toHaveBeenCalledWith(queuedLine, {
      toMasked: "an*@example.com",
      templateId: "t.x",
    });
    expect(info.mock.calls[0]?.[1]).not.toHaveProperty("subject");
  });

  it("keeps the subject in TARGET_ENV=test", async () => {
    envMock.MAIL_PROVIDER = "console";
    envMock.TARGET_ENV = "test";

    await mail.deliverQueuedMail(message);

    expect(info).toHaveBeenCalledWith(queuedLine, {
      toMasked: "an*@example.com",
      subject: "Hi",
      templateId: "t.x",
    });
  });

  it("keeps the subject in TARGET_ENV=staging", async () => {
    envMock.MAIL_PROVIDER = "console";
    envMock.TARGET_ENV = "staging";

    await mail.deliverQueuedMail(message);

    expect(info.mock.calls[0]?.[1]).toHaveProperty("subject", "Hi");
  });
});
