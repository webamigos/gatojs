// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ServiceRequestError } from "@/shared/lib/external-services/request-target";
import { ServiceCallError } from "@/shared/lib/external-services/service-call-error";
import { DomainError } from "@/shared/utils/error-handling";
import type { JobMap } from "../define-jobs";
import { createJobEnqueuer } from "../enqueue";
import { JobPayloadMismatchError } from "../envelope";
import { createJobRegistry } from "../registry";
import { createMemoryJobRuntime } from "../testing";

async function drainFailingJob(
  error: Error,
  options: { attempts?: number } = { attempts: 3 },
) {
  const run = vi.fn(async () => {
    throw error;
  });
  const jobs = {
    "reports.render": {
      scope: "organization",
      payload: z.object({ reportId: z.string() }),
      ...options,
      run,
    },
  };
  const registry = createJobRegistry({
    jobs: [{ module: "reports", value: jobs as unknown as JobMap }],
    schedules: [],
  });
  const runtime = createMemoryJobRuntime({ registry });
  const enqueueJob = createJobEnqueuer({
    registry: () => registry,
    runtimes: () => [runtime],
  });
  await enqueueJob(
    { organizationId: "org-a", actorUserId: "u1", serviceMode: false },
    "reports.render",
    { reportId: "r1" },
  );
  return { runs: await runtime.drain(), run };
}

describe("createMemoryJobRuntime with a failed service call", () => {
  it("runs the job once when the error is not retryable", async () => {
    const error = new ServiceCallError({
      service: "reports",
      code: "core.external-rejected",
      retryable: false,
      status: 422,
    });

    const { runs, run } = await drainFailingJob(error);

    expect(run).toHaveBeenCalledTimes(1);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: "failed", attempts: 1 });
    expect(runs[0].error).toBe(error);
  });

  it("uses all three attempts when the error is retryable", async () => {
    const error = new ServiceCallError({
      service: "reports",
      code: "core.external-busy",
      retryable: true,
      status: 429,
    });

    const { runs, run } = await drainFailingJob(error);

    expect(run).toHaveBeenCalledTimes(3);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: "failed", attempts: 3 });
    expect(runs[0].error).toBe(error);
  });
});

describe("createMemoryJobRuntime with a mistake in a service request", () => {
  it("runs the job once", async () => {
    const error = new ServiceRequestError("the body cannot be sent as JSON");

    const { runs, run } = await drainFailingJob(error);

    expect(run).toHaveBeenCalledTimes(1);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: "failed", attempts: 1 });
    expect(runs[0].error).toBe(error);
  });
});

describe("createMemoryJobRuntime with other errors", () => {
  it.each([
    ["a plain Error", new Error("boom")],
    [
      "a plain Error with a retryable property",
      Object.assign(new Error("boom"), { retryable: false }),
    ],
  ])("uses all three attempts for %s", async (_name, error) => {
    const { runs, run } = await drainFailingJob(error);

    expect(run).toHaveBeenCalledTimes(3);
    expect(runs[0]).toMatchObject({ status: "failed", attempts: 3 });
    expect(runs[0].error).toBe(error);
  });
});

describe("createMemoryJobRuntime with the default attempts", () => {
  it.each([
    ["a DomainError", new DomainError("report is locked")],
    [
      "a JobPayloadMismatchError",
      new JobPayloadMismatchError("reports.render"),
    ],
  ])("runs the job once for %s, as the worker does", async (_name, error) => {
    const { runs, run } = await drainFailingJob(error, {});

    expect(run).toHaveBeenCalledTimes(1);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: "failed", attempts: 1 });
    expect(runs[0].error).toBe(error);
  });

  it("runs the job three times for a plain Error", async () => {
    const error = new Error("boom");

    const { runs, run } = await drainFailingJob(error, {});

    expect(run).toHaveBeenCalledTimes(3);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: "failed", attempts: 3 });
    expect(runs[0].error).toBe(error);
  });
});
