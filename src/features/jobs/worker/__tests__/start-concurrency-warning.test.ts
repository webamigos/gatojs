// @vitest-environment node
import type { Logger } from "@gatojs/observability";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { moduleJobs } from "@/server-registry.generated";
import type { RegisteredJob } from "@/shared/lib/jobs";
import type { JobDefinition } from "@/shared/lib/jobs/define-jobs";
import { startWorker } from "../start";

const CLAMPED = "worker concurrency clamped to the database pool";
const POOL_TOO_SMALL =
  "JOBS_DB_POOL_MAX is too small for the number of job queues; raise JOBS_DB_POOL_MAX";

const JOBS_OF_THE_JOBS_MODULE = [
  "jobs.outbox-prune",
  "jobs.purge-organization",
  "jobs.organization-schedules-tick",
  "jobs.send-mail",
  "jobs.send-system-mail",
];

function jobsOf(modules: readonly string[]): RegisteredJob[] {
  return moduleJobs
    .filter(({ module }) => modules.includes(module))
    .flatMap(({ module, value }) =>
      Object.entries<JobDefinition>(value).map(([name, definition]) => ({
        name,
        module,
        definition,
      })),
    );
}

function job(
  name: string,
  slots: { concurrency?: number; dbConnections?: number } = {},
): RegisteredJob {
  return {
    name,
    module: "fixture",
    definition: {
      scope: "system",
      payload: z.object({}),
      run: () => undefined,
      ...slots,
    },
  };
}

async function start(jobs: readonly RegisteredJob[], defaultConcurrency = 5) {
  const log = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  } satisfies Logger;
  let concurrency: Readonly<Record<string, number>> = {};
  await startWorker({
    poolMax: 20,
    defaultConcurrency,
    log,
    verifyEnv: () => undefined,
    loadJobs: () => jobs,
    checkEviction: async () => undefined,
    createWorkers: async (input) => {
      concurrency = input.concurrency;
      return [];
    },
    reconcileSchedules: async () => undefined,
    startRelay: async () => undefined,
    installShutdownHandlers: () => undefined,
    startHttp: async () => undefined,
  });
  return { log, concurrency };
}

describe("the warning about worker concurrency with a pool of 20", () => {
  it("is not there for the five jobs of the jobs module at the defaults", async () => {
    const { log, concurrency } = await start(jobsOf(["jobs"]));

    expect(concurrency).toStrictEqual({
      "jobs.outbox-prune": 3,
      "jobs.purge-organization": 3,
      "jobs.organization-schedules-tick": 3,
      "jobs.send-mail": 3,
      "jobs.send-system-mail": 3,
    });
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(log.info).toHaveBeenCalledWith("worker concurrency plan", {
      plan: expect.objectContaining({
        budget: 18,
        totalRequested: 25,
        clamped: true,
        cutJobs: [],
      }),
    });
    expect(log.warn).not.toHaveBeenCalled();
    expect(log.error).not.toHaveBeenCalled();
  });

  it("is not there for all built-in modules at the defaults", async () => {
    const { log } = await start(
      jobsOf(["audit-logs", "jobs", "uploads", "webhooks"]),
    );

    expect(log.info).toHaveBeenCalledTimes(1);
    expect(log.warn).not.toHaveBeenCalled();
    expect(log.error).not.toHaveBeenCalled();
  });

  it("names the one job whose own concurrency was cut", async () => {
    const { log, concurrency } = await start([
      ...jobsOf(["jobs"]),
      job("invoices.sync", { concurrency: 10 }),
    ]);

    expect(concurrency).toStrictEqual({
      "jobs.outbox-prune": 2,
      "jobs.purge-organization": 2,
      "jobs.organization-schedules-tick": 2,
      "jobs.send-mail": 2,
      "jobs.send-system-mail": 2,
      "invoices.sync": 5,
    });
    expect(log.warn.mock.calls).toStrictEqual([
      [CLAMPED, { budget: 18, totalRequested: 35, jobs: ["invoices.sync"] }],
    ]);
  });

  it("names a job whose own concurrency equals the default", async () => {
    const { log } = await start([
      ...jobsOf(["jobs"]),
      job("invoices.sync", { concurrency: 5 }),
    ]);

    expect(log.warn.mock.calls).toStrictEqual([
      [CLAMPED, { budget: 18, totalRequested: 30, jobs: ["invoices.sync"] }],
    ]);
  });

  it("is not there when the job with its own concurrency keeps it", async () => {
    const { log, concurrency } = await start([
      ...jobsOf(["jobs"]),
      job("invoices.sync", { concurrency: 1 }),
    ]);

    expect(concurrency["invoices.sync"]).toBe(1);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it.each([6, 10])(
    "names every job when JOBS_CONCURRENCY was raised to %i",
    async (defaultConcurrency) => {
      const { log } = await start(jobsOf(["jobs"]), defaultConcurrency);

      expect(log.warn).toHaveBeenCalledTimes(1);
      expect(log.warn).toHaveBeenCalledWith(
        CLAMPED,
        expect.objectContaining({ budget: 18, jobs: JOBS_OF_THE_JOBS_MODULE }),
      );
    },
  );

  it("is not there when JOBS_CONCURRENCY=3 fits the pool", async () => {
    const { log, concurrency } = await start(jobsOf(["jobs"]), 3);

    expect(Object.values(concurrency)).toStrictEqual([3, 3, 3, 3, 3]);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("does not count a job that keeps its slots because it holds few connections", async () => {
    const { log, concurrency } = await start([
      ...jobsOf(["jobs"]),
      job("invoices.send", { concurrency: 20, dbConnections: 2 }),
    ]);

    expect(concurrency["invoices.send"]).toBe(20);
    expect(concurrency["jobs.send-mail"]).toBe(3);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("gives way to the error when there are more queues than connections", async () => {
    const { log } = await start([
      job("project.job-01"),
      job("project.job-02"),
      job("project.job-03"),
      job("project.job-04"),
      job("project.job-05"),
      job("project.job-06"),
      job("project.job-07"),
      job("project.job-08"),
      job("project.job-09"),
      job("project.job-10"),
      job("project.job-11"),
      job("project.job-12"),
      job("project.job-13"),
      job("project.job-14"),
      job("project.job-15"),
      job("project.job-16"),
      job("project.job-17"),
      job("project.job-18"),
      job("project.job-19"),
    ]);

    expect(log.error.mock.calls).toStrictEqual([
      [POOL_TOO_SMALL, { budget: 18, queues: 19 }],
    ]);
    expect(log.warn).not.toHaveBeenCalled();
  });
});
