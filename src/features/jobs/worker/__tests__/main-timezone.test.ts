// @vitest-environment node
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import type {
  JobProcessor,
  JobWorkersOptions,
} from "@/features/jobs/runtime/consumer";
import type { StartWorkerDeps } from "@/features/jobs/worker/start";

const ORGANIZATION_JOB = "jobs.timezone-probe";
const SYSTEM_JOB = "jobs.system-timezone-probe";
const SCHEDULE = "jobs.nightly-probe";
const SECOND_SCHEDULE = "jobs.weekly-probe";

const { state } = vi.hoisted(() => ({
  state: {
    timezone: undefined as string | undefined,
    organization: null as { timezone: string | null } | null,
    jobs: {} as Record<string, unknown>,
    schedules: {} as Record<string, unknown>,
    scheduleOverrides: {} as Record<string, unknown>,
    deps: undefined as StartWorkerDeps | undefined,
    processor: undefined as JobProcessor | undefined,
    seen: [] as string[],
  },
}));

vi.mock("@/server-registry.generated", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  get gatoConfig() {
    return {
      ...(state.timezone === undefined ? {} : { timezone: state.timezone }),
      modules: { jobs: { schedules: state.scheduleOverrides } },
    };
  },
  get moduleJobs() {
    return [{ module: "jobs", value: state.jobs }];
  },
  get moduleSchedules() {
    return [{ module: "jobs", value: state.schedules }];
  },
  moduleSubscribers: [],
  logSinks: [],
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    organization: {
      findUnique: async ({ select }: { select: Record<string, boolean> }) =>
        state.organization === null
          ? null
          : selectedColumns(state.organization, select),
    },
  },
}));
vi.mock("@/features/jobs/runtime/consumer", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  createJobWorkers: async ({ processor }: JobWorkersOptions) => {
    state.processor = processor;
    return [];
  },
}));
vi.mock("@/features/jobs/worker/start", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  startWorker: async (deps: StartWorkerDeps) => {
    state.deps = deps;
  },
}));

function selectedColumns(
  row: Record<string, unknown>,
  select: Record<string, boolean>,
) {
  return Object.fromEntries(
    Object.entries(row).filter(([column]) => select[column] === true),
  );
}

function probe(scope: "organization" | "system") {
  return {
    scope,
    payload: z.object({}),
    run: (_payload: unknown, ctx: { timezone: string }) => {
      state.seen.push(ctx.timezone);
    },
  };
}

function jobData(organizationId: string | null) {
  return {
    v: 1,
    organizationId,
    actorUserId: null,
    serviceMode: false,
    cause: null,
    trace: null,
    failedReportedAt: null,
    payload: {},
  };
}

async function workerProcessor(): Promise<JobProcessor> {
  vi.resetModules();
  await import("@/features/jobs/worker/main");
  const deps = await vi.waitFor(
    () => {
      expect(state.deps).toBeDefined();
      return state.deps as StartWorkerDeps;
    },
    { timeout: 20_000 },
  );
  await deps.createWorkers({ jobs: deps.loadJobs(), concurrency: {} });
  return state.processor as JobProcessor;
}

async function runJob(
  name: string,
  organizationId: string | null,
  repeatJobKey?: string,
) {
  const processor = await workerProcessor();
  return processor({
    id: "job-1",
    name,
    data: jobData(organizationId),
    attemptsMade: 0,
    opts: {},
    repeatJobKey,
    updateProgress: async () => undefined,
  });
}

function nightly(definition: { timezone?: string } = {}) {
  return {
    [SCHEDULE]: {
      job: SYSTEM_JOB,
      cron: "0 3 * * *",
      enabledByDefault: true,
      ...definition,
    },
  };
}

function nightlyInTokyoAndWeeklyInNewYork() {
  return {
    ...nightly({ timezone: "Asia/Tokyo" }),
    [SECOND_SCHEDULE]: {
      job: SYSTEM_JOB,
      cron: "0 4 * * 1",
      enabledByDefault: true,
      timezone: "America/New_York",
    },
  };
}

beforeAll(async () => {
  await import("@/server-registry.generated");
}, 60_000);

beforeEach(() => {
  state.timezone = undefined;
  state.organization = null;
  state.jobs = {
    [ORGANIZATION_JOB]: probe("organization"),
    [SYSTEM_JOB]: probe("system"),
  };
  state.schedules = {};
  state.scheduleOverrides = {};
  state.deps = undefined;
  state.processor = undefined;
  state.seen = [];
  vi.stubEnv("REDIS_URL", "redis://127.0.0.1:1");
  vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

it("a system job in the worker gets the app timezone of the gato config", async () => {
  state.timezone = "Asia/Tokyo";

  expect(await runJob(SYSTEM_JOB, null)).toBe("completed");

  expect(state.seen).toStrictEqual(["Asia/Tokyo"]);
}, 60_000);

it("a system job in the worker gets UTC when the gato config has no timezone", async () => {
  expect(await runJob(SYSTEM_JOB, null)).toBe("completed");

  expect(state.seen).toStrictEqual(["UTC"]);
}, 60_000);

it("an organization without a timezone gets the app timezone in the worker", async () => {
  state.timezone = "Europe/Warsaw";
  state.organization = { timezone: null };

  expect(await runJob(ORGANIZATION_JOB, "org-a")).toBe("completed");

  expect(state.seen).toStrictEqual(["Europe/Warsaw"]);
}, 60_000);

it("an organization with a timezone gets its own in the worker", async () => {
  state.timezone = "Europe/Warsaw";
  state.organization = { timezone: "America/New_York" };

  expect(await runJob(ORGANIZATION_JOB, "org-a")).toBe("completed");

  expect(state.seen).toStrictEqual(["America/New_York"]);
}, 60_000);

it("the worker skips a job whose organization is gone", async () => {
  state.timezone = "Europe/Warsaw";

  expect(await runJob(ORGANIZATION_JOB, "org-a")).toBe("skipped");

  expect(state.seen).toStrictEqual([]);
}, 60_000);

it("a system job in the worker gets the zone its schedule declares", async () => {
  state.timezone = "Europe/Warsaw";
  state.schedules = nightly({ timezone: "Asia/Tokyo" });

  expect(await runJob(SYSTEM_JOB, null, SCHEDULE)).toBe("completed");

  expect(state.seen).toStrictEqual(["Asia/Tokyo"]);
}, 60_000);

it("a schedule zone overridden in the gato config wins over the declared one", async () => {
  state.timezone = "Europe/Warsaw";
  state.schedules = nightly({ timezone: "Asia/Tokyo" });
  state.scheduleOverrides = { [SCHEDULE]: { timezone: "America/New_York" } };

  expect(await runJob(SYSTEM_JOB, null, SCHEDULE)).toBe("completed");

  expect(state.seen).toStrictEqual(["America/New_York"]);
}, 60_000);

it("a schedule without a zone gives its system job the app timezone", async () => {
  state.timezone = "Europe/Warsaw";
  state.schedules = nightly();

  expect(await runJob(SYSTEM_JOB, null, SCHEDULE)).toBe("completed");

  expect(state.seen).toStrictEqual(["Europe/Warsaw"]);
}, 60_000);

it("a system job of a schedule disabled in the gato config gets the app timezone", async () => {
  state.timezone = "Europe/Warsaw";
  state.schedules = nightly({ timezone: "Asia/Tokyo" });
  state.scheduleOverrides = { [SCHEDULE]: { enabled: false } };

  expect(await runJob(SYSTEM_JOB, null, SCHEDULE)).toBe("completed");

  expect(state.seen).toStrictEqual(["Europe/Warsaw"]);
}, 60_000);

it("a system job gets the zone of the schedule that started it when another schedule has a different zone", async () => {
  state.timezone = "Europe/Warsaw";
  state.schedules = nightlyInTokyoAndWeeklyInNewYork();

  expect(await runJob(SYSTEM_JOB, null, SECOND_SCHEDULE)).toBe("completed");

  expect(state.seen).toStrictEqual(["America/New_York"]);
}, 60_000);

it("a system job of an unknown schedule gets the app timezone, not the zone of another schedule", async () => {
  state.timezone = "Europe/Warsaw";
  state.schedules = nightlyInTokyoAndWeeklyInNewYork();

  expect(await runJob(SYSTEM_JOB, null, "jobs.removed-probe")).toBe(
    "completed",
  );

  expect(state.seen).toStrictEqual(["Europe/Warsaw"]);
}, 60_000);
