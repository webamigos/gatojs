// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.hoisted(() => {
  process.env.REDIS_URL = "redis://redis.example:6390";
  process.env.JOBS_PREFIX = "jobs_unit_prefix";
});

const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));
const info = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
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
const runtimes = vi.hoisted(() => ({
  list: [] as unknown[],
  modules: [] as unknown[],
}));

vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info, error: vi.fn(), warn, debug: vi.fn() },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  get moduleJobs() {
    return runtimes.modules;
  },
  moduleSchedules: [],
  get jobRuntimes() {
    return runtimes.list;
  },
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
}));

type Mail = typeof import("@/shared/lib/mail");
type Testing = typeof import("@/shared/lib/mail/testing");
type JobsTesting = typeof import("@/shared/lib/jobs/testing");

let mail: Mail;
let mailTesting: Testing;
let memory: ReturnType<JobsTesting["createMemoryJobRuntime"]>;
let jobsDeclared: typeof import("../jobs").jobs;

async function installRuntime() {
  const jobsLib = await import("@/shared/lib/jobs");
  const jobsTesting = await import("@/shared/lib/jobs/testing");
  const declared = await import("../jobs");
  jobsDeclared = declared.jobs;
  const registry = jobsLib.createJobRegistry({
    jobs: [{ module: "jobs", value: declared.jobs }],
    schedules: [],
  });
  memory = jobsTesting.createMemoryJobRuntime({ registry });
  runtimes.modules.splice(0, runtimes.modules.length, {
    module: "jobs",
    value: declared.jobs,
  });
  runtimes.list.splice(0, runtimes.list.length, memory);
  return { jobsLib, registry };
}

function greeting() {
  return mail.defineEmail({
    id: "test.greeting",
    props: z.object({ name: z.string() }),
    subject: ({ props }) => `Hello ${props.name}`,
    render: ({ props }) => <p>Hello {props.name}</p>,
  });
}

const sendQueued = (extra: Record<string, unknown> = {}) =>
  mail.sendEmail({
    template: greeting(),
    to: "ann@example.com",
    props: { name: "Ann" },
    locale: "en",
    delivery: "queued",
    organizationId: "org-a",
    ...extra,
  } as never);

beforeEach(async () => {
  envMock.MAIL_PROVIDER = undefined;
  envMock.SMTP_URL = "smtp://127.0.0.1:1025";
  envMock.EMAIL_FROM = "Gato Project <noreply@example.com>";
  sendMail.mockReset();
  sendMail.mockResolvedValue({ messageId: "<smtp-1@example.com>" });
  vi.resetModules();
  mail = await import("@/shared/lib/mail");
  mailTesting = await import("@/shared/lib/mail/testing");
});

describe("mail job declarations", () => {
  beforeEach(async () => {
    await installRuntime();
  });

  it.each([
    ["jobs.send-mail", "organization"],
    ["jobs.send-system-mail", "system"],
  ] as const)(
    "%s has its scope, five attempts and exponential backoff",
    (name, scope) => {
      expect(jobsDeclared[name]).toMatchObject({
        scope,
        attempts: 5,
        backoff: { type: "exponential", delayMs: 30_000 },
      });
    },
  );

  it.each(["jobs.send-mail", "jobs.send-system-mail"] as const)(
    "%s keeps completed jobs for an hour and failed ones for seven days",
    (name) => {
      expect(jobsDeclared[name].retain).toEqual({
        completed: { ageSeconds: 3600 },
        failed: { ageSeconds: 604800 },
      });
    },
  );

  it("builds a registry over the real jobs file without a sensitive-key or ownership problem", async () => {
    const { jobsLib } = await installRuntime();
    const declared = await import("../jobs");

    expect(() =>
      jobsLib.createJobRegistry({
        jobs: [{ module: "jobs", value: declared.jobs }],
        schedules: [{ module: "jobs", value: declared.schedules }],
      }),
    ).not.toThrow();
  });
});

describe("queued mail end to end", () => {
  beforeEach(async () => {
    await installRuntime();
  });

  it("queues without calling the provider, then sends once from the configured sender when the runtime drains", async () => {
    const result = await sendQueued({ idempotencyKey: "invoice-42" });

    expect(result).toEqual({ ok: true, queued: true, id: null });
    expect(memory.entries).toHaveLength(1);
    expect(memory.entries[0]).toMatchObject({
      job: "jobs.send-mail",
      organizationId: "org-a",
    });
    expect(sendMail).not.toHaveBeenCalled();

    const runs = await memory.drain();

    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      job: "jobs.send-mail",
      status: "completed",
      attempts: 1,
    });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0]?.[0]).toMatchObject({
      from: { name: "Gato Project", address: "noreply@example.com" },
      to: "ann@example.com",
      subject: "Hello Ann",
    });
  });

  it("sends the system mail through jobs.send-system-mail", async () => {
    await sendQueued({ organizationId: undefined });

    const runs = await memory.drain();

    expect(runs[0]).toMatchObject({
      job: "jobs.send-system-mail",
      status: "completed",
    });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("sends a duplicate idempotency key only once", async () => {
    await sendQueued({ idempotencyKey: "invoice-42" });
    await sendQueued({ idempotencyKey: "invoice-42" });

    await memory.drain();

    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("retries a provider failure and completes on the third attempt", async () => {
    sendMail
      .mockRejectedValueOnce(new Error("temporary"))
      .mockRejectedValueOnce(new Error("temporary"))
      .mockResolvedValue({ messageId: "<ok@example.com>" });
    await sendQueued();

    const runs = await memory.drain();

    expect(runs[0]).toMatchObject({ status: "completed", attempts: 3 });
    expect(sendMail).toHaveBeenCalledTimes(3);
  });

  it("reports a failed run after five attempts when the provider always fails", async () => {
    sendMail.mockRejectedValue(new Error("down"));
    await sendQueued();

    const runs = await memory.drain();

    expect(runs[0]).toMatchObject({
      job: "jobs.send-mail",
      status: "failed",
      attempts: 5,
    });
    expect(sendMail).toHaveBeenCalledTimes(5);
  });

  it("does not retry a queued payload whose recipient is invalid", async () => {
    const { jobsLib } = await installRuntime();
    const enqueue = jobsLib.createJobEnqueuer({
      registry: () =>
        jobsLib.createJobRegistry({
          jobs: [{ module: "jobs", value: jobsDeclared }],
          schedules: [],
        }),
      runtimes: () => [memory],
    });
    await enqueue(
      { organizationId: "org-a", actorUserId: null, serviceMode: false },
      "jobs.send-mail",
      { to: "bad", subject: "S", html: "<p>x</p>", text: "x" },
    );

    const runs = await memory.drain();

    expect(runs[0]).toMatchObject({ status: "failed", attempts: 1 });
    expect(runs[0]?.error).toBeInstanceOf(jobsLib.JobFailure);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("neither sends nor records a second entry when drained under captureMail", async () => {
    const capture = mailTesting.captureMail();

    const result = await sendQueued();
    const runs = await memory.drain();

    expect(result).toEqual({ ok: true, queued: true, id: null });
    expect(capture.sent).toHaveLength(1);
    expect(capture.sent[0]).toMatchObject({
      delivery: "queued",
      organizationId: "org-a",
      subject: "Hello Ann",
    });
    expect(memory.entries).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: "completed" });
    expect(capture.sent).toHaveLength(1);
    expect(sendMail).not.toHaveBeenCalled();
    capture.restore();
  });

  it("does not log the recipient address when the job fails", async () => {
    sendMail.mockRejectedValue(new Error("down"));
    await sendQueued();

    await memory.drain();

    expect(JSON.stringify([info.mock.calls, warn.mock.calls])).not.toContain(
      "ann@example.com",
    );
  });
});
