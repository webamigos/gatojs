// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

type Row = Record<string, unknown>;

const tables = vi.hoisted(() => ({
  user: {} as Record<string, Row>,
  organization: {} as Record<string, Row>,
  session: {} as Record<string, Row>,
}));
const info = vi.hoisted(() => vi.fn());
const error = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
const debug = vi.hoisted(() => vi.fn());
const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: "console" as "smtp" | "resend" | "console" | undefined,
  RESEND_API_KEY: undefined as string | undefined,
  SMTP_URL: undefined as string | undefined,
  SMTP_HOST: undefined as string | undefined,
  SMTP_PORT: 587,
  SMTP_USER: undefined as string | undefined,
  SMTP_PASS: undefined as string | undefined,
  SMTP_SECURE: false,
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  TARGET_ENV: "test" as string,
  IMPERSONATION_NOTIFY: true,
}));
const registry = vi.hoisted(() => ({
  moduleJobs: [] as unknown[],
  jobRuntimes: [] as unknown[],
}));

vi.mock("@/shared/lib/logger", () => ({
  logger: { info, error, warn, debug },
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

function delegate(table: Record<string, Row>) {
  const find = async (args: { where: { id?: string } }) =>
    table[args.where.id ?? ""] ?? null;
  return { findUnique: find, findFirst: find };
}

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    user: delegate(tables.user),
    organization: delegate(tables.organization),
    session: delegate(tables.session),
  },
}));

type Testing = typeof import("@/shared/lib/mail/testing");
type Subscriber = {
  id: string;
  run: (event: unknown) => Promise<void> | void;
};

let capture: ReturnType<Testing["captureMail"]>;
let subscriber: Subscriber;
let memory: {
  entries: readonly { job: string; organizationId: string | null }[];
  drain(): Promise<unknown>;
};
let scope: typeof import("@/shared/lib/tenant-scope/organization-scope");

const STARTED_AT = "2026-12-13T09:00:00.000Z";
const EXPIRES_AT = "2026-12-13T09:30:00.000Z";

function startedEvent(organizationId = "org-a") {
  return Object.freeze({
    id: "0190a000-0000-7000-8000-000000000001",
    occurredAt: "2026-12-19T10:00:00.000Z",
    name: "users.impersonation-started",
    organizationId,
    actorUserId: "u-super",
    serviceMode: false,
    impersonatedBy: null,
    payload: Object.freeze({
      targetUserId: "u-target",
      reason: "TICKET-42",
      sessionId: "s-1",
      expiresAt: EXPIRES_AT,
    }),
  });
}

beforeEach(async () => {
  tables.user["u-target"] = {
    id: "u-target",
    email: "target@example.com",
    name: "Target Person",
    role: "user",
  };
  tables.user["u-super"] = {
    id: "u-super",
    email: "super@example.com",
    name: "Super Person",
    role: "superadmin",
  };
  tables.organization["org-a"] = {
    id: "org-a",
    name: "Acme",
    slug: "acme",
    timezone: "Europe/Warsaw",
  };
  tables.organization["org-b"] = {
    id: "org-b",
    name: "Globex",
    slug: "globex",
    timezone: "Europe/Warsaw",
  };
  tables.session["s-1"] = {
    id: "s-1",
    userId: "u-target",
    createdAt: new Date(STARTED_AT),
    expiresAt: new Date(EXPIRES_AT),
    impersonatedBy: "u-super",
  };
  envMock.IMPERSONATION_NOTIFY = true;
  info.mockReset();
  error.mockReset();
  warn.mockReset();
  vi.resetModules();
  const jobsLib = await import("@/shared/lib/jobs");
  const jobsTesting = await import("@/shared/lib/jobs/testing");
  scope = await import("@/shared/lib/tenant-scope/organization-scope");
  const payload = z.object({
    to: z.string(),
    subject: z.string(),
    html: z.string(),
    text: z.string(),
    templateId: z.string().optional(),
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
  const runtime = jobsTesting.createMemoryJobRuntime({ registry: jobRegistry });
  memory = runtime;
  registry.moduleJobs.splice(0, registry.moduleJobs.length, ...modules);
  registry.jobRuntimes.splice(0, registry.jobRuntimes.length, {
    via: "outbox",
    enqueue: async (
      entry: { organizationId: string | null; job: string },
      options: unknown,
    ) => {
      if (
        entry.organizationId === null &&
        scope.currentOrganizationScope() !== undefined
      ) {
        throw new jobsLib.JobOptionsError(
          `system job ${entry.job} cannot be enqueued inside an organization scope`,
        );
      }
      return runtime.enqueue(entry as never, options as never);
    },
  });
  const testing = await import("@/shared/lib/mail/testing");
  capture = testing.captureMail();
  const { subscribers } = await import("../subscribers");
  const entry = (subscribers as Record<string, unknown>)[
    "users.impersonation-started"
  ];
  const list = (Array.isArray(entry) ? entry : [entry]) as Subscriber[];
  subscriber = list[0];
});

afterEach(() => {
  capture.restore();
});

describe("impersonation notice with a jobs runtime", () => {
  it("queues the notice for the event's organization", async () => {
    await scope.runInOrganizationScope("org-a", async () => {
      await subscriber.run(startedEvent("org-a"));
    });

    expect(capture.sent).toHaveLength(1);
    expect(capture.sent[0]).toMatchObject({
      templateId: "users.impersonation-notice",
      delivery: "queued",
      organizationId: "org-a",
      to: "target@example.com",
    });
    expect(memory.entries).toHaveLength(1);
    expect(memory.entries[0]).toMatchObject({
      job: "jobs.send-mail",
      organizationId: "org-a",
    });
  });

  it("queues under the organization of the event, not another one", async () => {
    await scope.runInOrganizationScope("org-b", async () => {
      await subscriber.run(startedEvent("org-b"));
    });

    expect(capture.sent[0]?.organizationId).toBe("org-b");
    expect(memory.entries[0]?.organizationId).toBe("org-b");
  });

  it("logs no warning about an organization scope", async () => {
    await scope.runInOrganizationScope("org-a", async () => {
      await subscriber.run(startedEvent("org-a"));
    });

    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("queues the notice outside an organization scope too", async () => {
    await subscriber.run(startedEvent("org-a"));

    expect(capture.sent[0]).toMatchObject({
      delivery: "queued",
      organizationId: "org-a",
    });
  });
});
