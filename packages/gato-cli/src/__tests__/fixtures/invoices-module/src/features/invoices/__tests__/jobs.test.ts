// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/shared/lib/logger";
import {
  createJobRegistry,
  type JobEnqueueResult,
  type JobMap,
  type ScheduleMap,
} from "@/shared/lib/jobs";
import {
  createMemoryJobRuntime,
  createTestJobContext,
} from "@/shared/lib/jobs/testing";
import { jobs, schedules } from "../jobs";

const REQUIRES_JOBS = [
  { key: "invoices", requires: ["uploads", "jobs"] },
  { key: "jobs" },
];

function registry() {
  return createJobRegistry({
    jobs: [{ module: "invoices", value: jobs as unknown as JobMap }],
    schedules: [
      { module: "invoices", value: schedules as unknown as ScheduleMap },
    ],
    modules: REQUIRES_JOBS,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("invoices jobs", () => {
  it("declares exactly the jobs invoices.daily-summary and invoices.recalculate", () => {
    expect(Object.keys(jobs).sort()).toEqual([
      "invoices.daily-summary",
      "invoices.recalculate",
    ]);
  });

  it("declares both jobs with organization scope", () => {
    expect(jobs["invoices.daily-summary"].scope).toBe("organization");
    expect(jobs["invoices.recalculate"].scope).toBe("organization");
  });

  it("accepts an invoiceId payload for invoices.recalculate and rejects a missing one", () => {
    const schema = jobs["invoices.recalculate"].payload;

    expect(schema.safeParse({ invoiceId: "inv-1" }).success).toBe(true);
    expect(schema.safeParse({}).success).toBe(false);
    expect(schema.safeParse({ invoiceId: 7 }).success).toBe(false);
  });

  it("registers in a job registry without problems", () => {
    expect(() => registry()).not.toThrow();
  });

  it("declares the daily summary schedule at 08:00 in organization time, enabled by default", () => {
    expect(schedules).toEqual({
      "invoices.daily-summary-8am": {
        job: "invoices.daily-summary",
        cron: "0 8 * * *",
        timezone: "organization",
        enabledByDefault: true,
      },
    });
  });

  it("resolves the schedule to the organization timezone of the enabled invoices module", () => {
    const effective = registry().effectiveSchedules(["invoices", "jobs"]);

    expect(effective).toEqual([
      {
        id: "invoices.daily-summary-8am",
        module: "invoices",
        job: "invoices.daily-summary",
        scope: "organization",
        cron: "0 8 * * *",
        timezone: "organization",
        settings: {},
      },
    ]);
  });

  it("the daily summary handler only writes a log line and enqueues nothing", async () => {
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const ctx = createTestJobContext({ organizationId: "org-a" });

    await jobs["invoices.daily-summary"].run({}, ctx as never);

    expect(info).toHaveBeenCalledTimes(1);
    expect(ctx.enqueued).toEqual([]);
  });

  it("the recalculate handler logs the invoice id of the payload", async () => {
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const ctx = createTestJobContext({ organizationId: "org-a" });

    await jobs["invoices.recalculate"].run(
      { invoiceId: "inv-9" },
      ctx as never,
    );

    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0][0]).toBe("invoice recalculated");
    expect(info.mock.calls[0][1]).toMatchObject({ invoiceId: "inv-9" });
  });

  it("drains an enqueued invoices.recalculate through the memory runtime as completed", async () => {
    vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const runtime = createMemoryJobRuntime({ registry: registry() });
    const result: JobEnqueueResult = await runtime.enqueue(
      {
        job: "invoices.recalculate",
        organizationId: "org-a",
        envelope: {
          v: 1,
          organizationId: "org-a",
          actorUserId: "user-a",
          serviceMode: false,
          cause: null,
          trace: null,
          failedReportedAt: null,
          payload: { invoiceId: "inv-1" },
        } as never,
        keyHash: null,
        coalesceKey: null,
        traceparent: null,
        delayMs: 0,
      },
      {},
    );

    const runs = await runtime.drain();

    expect(result.duplicate).toBe(false);
    expect(runs).toHaveLength(1);
    expect(runs[0].job).toBe("invoices.recalculate");
    expect(runs[0].status).toBe("completed");
  });

  it("fails an invoices.recalculate entry whose payload has no invoiceId without running the handler", async () => {
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const runtime = createMemoryJobRuntime({ registry: registry() });
    await runtime.enqueue(
      {
        job: "invoices.recalculate",
        organizationId: "org-a",
        envelope: {
          v: 1,
          organizationId: "org-a",
          actorUserId: "user-a",
          serviceMode: false,
          cause: null,
          trace: null,
          failedReportedAt: null,
          payload: {},
        } as never,
        keyHash: null,
        coalesceKey: null,
        traceparent: null,
        delayMs: 0,
      },
      {},
    );

    const runs = await runtime.drain();

    expect(runs[0].status).toBe("failed");
    expect(info).not.toHaveBeenCalled();
  });
});
