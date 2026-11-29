// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { JobEnqueueResult } from "../define-jobs";
import type { JobOutboxEntry, JobRuntime } from "../runtime";

const registry = vi.hoisted(() => ({
  runtimes: [] as JobRuntime[],
  gatoConfig: {} as Record<string, unknown>,
}));

vi.mock("@/server-registry.generated", async () => {
  const { z } = await import("zod");
  return {
    moduleJobs: [
      {
        module: "maintenance",
        value: {
          "maintenance.prune": {
            scope: "system",
            payload: z.object({ olderThanDays: z.number() }),
            run: () => undefined,
          },
        },
      },
      {
        module: "invoices",
        value: {
          "invoices.render-pdf": {
            scope: "organization",
            payload: z.object({ invoiceId: z.string() }),
            run: () => undefined,
          },
        },
      },
    ],
    moduleSchedules: [{ module: "maintenance", value: {} }],
    jobRuntimes: registry.runtimes,
    gatoConfig: registry.gatoConfig,
  };
});

interface RecordingRuntime extends JobRuntime {
  readonly calls: { entry: JobOutboxEntry; options: { tx?: unknown } }[];
}

function recordingRuntime(result: JobEnqueueResult): RecordingRuntime {
  const calls: { entry: JobOutboxEntry; options: { tx?: unknown } }[] = [];
  return {
    calls,
    enqueue: async (entry, options) => {
      calls.push({ entry, options });
      return result;
    },
  };
}

async function load(
  runtimes: JobRuntime[],
  gatoConfig: Record<string, unknown> = {},
) {
  registry.runtimes.splice(0, registry.runtimes.length, ...runtimes);
  for (const key of Object.keys(registry.gatoConfig)) {
    delete registry.gatoConfig[key];
  }
  Object.assign(registry.gatoConfig, gatoConfig);
  vi.resetModules();
  const { enqueueJob } = await import("../enqueue-job");
  const { systemOrigin } = await import("../origin");
  const runtime = await import("../runtime");
  const { GatoConfigError } = await import("@/shared/lib/modules/gato-config");
  return { enqueueJob, systemOrigin, runtime, GatoConfigError };
}

async function rejection(promise: Promise<unknown>): Promise<Error> {
  const outcome = await promise.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(outcome).toBeInstanceOf(Error);
  return outcome as Error;
}

describe("enqueueJob bound to the generated server registry", () => {
  it("rejects with JobsUnavailableError when jobRuntimes is empty", async () => {
    const { enqueueJob, systemOrigin, runtime } = await load([]);

    const error = await rejection(
      enqueueJob(systemOrigin("t"), "maintenance.prune", { olderThanDays: 30 }),
    );

    expect(error).toBeInstanceOf(runtime.JobsUnavailableError);
    expect(error.name).toBe("JobsUnavailableError");
    expect(error.message).toBe("jobs module is not installed or disabled");
  });

  it("calls the enqueue of the one registered runtime once and returns its result", async () => {
    const first = recordingRuntime({ outboxId: "outbox-7", duplicate: false });
    const { enqueueJob, systemOrigin } = await load([first]);

    const result = await enqueueJob(systemOrigin("t"), "maintenance.prune", {
      olderThanDays: 30,
    });

    expect(result).toEqual({ outboxId: "outbox-7", duplicate: false });
    expect(first.calls).toHaveLength(1);
    expect(first.calls[0].entry.job).toBe("maintenance.prune");
    expect(first.calls[0].entry.organizationId).toBeNull();
  });

  it("uses only the first runtime when two are registered", async () => {
    const first = recordingRuntime({ outboxId: "outbox-1", duplicate: false });
    const second = recordingRuntime({ outboxId: "outbox-2", duplicate: true });
    const { enqueueJob, systemOrigin } = await load([first, second]);

    await expect(
      enqueueJob(systemOrigin("t"), "maintenance.prune", { olderThanDays: 1 }),
    ).resolves.toEqual({ outboxId: "outbox-1", duplicate: false });
    expect(first.calls).toHaveLength(1);
    expect(second.calls).toHaveLength(0);
  });

  it("resolves an organization job declared in moduleJobs for an organization origin", async () => {
    const first = recordingRuntime({ outboxId: "outbox-3", duplicate: false });
    const { enqueueJob } = await load([first]);

    await enqueueJob(
      { organizationId: "org-a", actorUserId: "u1", serviceMode: false },
      "invoices.render-pdf",
      { invoiceId: "i1" },
    );

    expect(first.calls).toHaveLength(1);
    expect(first.calls[0].entry.job).toBe("invoices.render-pdf");
    expect(first.calls[0].entry.organizationId).toBe("org-a");
  });

  it("rejects a job name that no module declares and calls no runtime", async () => {
    const first = recordingRuntime({ outboxId: "outbox-4", duplicate: false });
    const { enqueueJob, systemOrigin, runtime } = await load([first]);

    const error = await rejection(
      enqueueJob(systemOrigin("t"), "maintenance.vacuum", {}),
    );

    expect(error).toBeInstanceOf(runtime.JobPayloadError);
    expect(error.message).toBe("unknown job maintenance.vacuum");
    expect(first.calls).toHaveLength(0);
  });

  it("enqueues twice through the same binding", async () => {
    const first = recordingRuntime({ outboxId: "outbox-5", duplicate: false });
    const { enqueueJob, systemOrigin } = await load([first]);

    await enqueueJob(systemOrigin("a"), "maintenance.prune", {
      olderThanDays: 1,
    });
    await enqueueJob(systemOrigin("b"), "maintenance.prune", {
      olderThanDays: 2,
    });

    expect(first.calls).toHaveLength(2);
  });

  it("passes the generated runtimes to the enqueuer as given, without unwrapping", async () => {
    const first = recordingRuntime({ outboxId: "outbox-6", duplicate: true });
    const { enqueueJob, systemOrigin } = await load([first]);

    await expect(
      enqueueJob(systemOrigin("t"), "maintenance.prune", { olderThanDays: 3 }),
    ).resolves.toEqual({ outboxId: "outbox-6", duplicate: true });
    expect(first.calls).toHaveLength(1);
  });

  it("builds the registry with the gatoConfig of the server registry and rejects an override of an unknown schedule", async () => {
    const first = recordingRuntime({ outboxId: "outbox-8", duplicate: false });
    const { enqueueJob, systemOrigin, GatoConfigError } = await load([first], {
      modules: { maintenance: { schedules: { "maintenance.nope": null } } },
    });

    const error = await rejection(
      enqueueJob(systemOrigin("t"), "maintenance.prune", { olderThanDays: 30 }),
    );

    expect(error).toBeInstanceOf(GatoConfigError);
    expect(error.name).toBe("GatoConfigError");
    expect((error as InstanceType<typeof GatoConfigError>).problems).toEqual([
      "modules.maintenance.schedules.maintenance.nope: unknown schedule: maintenance.nope",
    ]);
    expect(error.message).toContain(
      "- modules.maintenance.schedules.maintenance.nope: unknown schedule: maintenance.nope",
    );
    expect(first.calls).toHaveLength(0);
  });

  it("enqueues normally when the gatoConfig of the server registry overrides no unknown schedule", async () => {
    const first = recordingRuntime({ outboxId: "outbox-9", duplicate: false });
    const { enqueueJob, systemOrigin } = await load([first], {
      modules: { maintenance: { schedules: {} } },
    });

    await expect(
      enqueueJob(systemOrigin("t"), "maintenance.prune", { olderThanDays: 30 }),
    ).resolves.toEqual({ outboxId: "outbox-9", duplicate: false });
    expect(first.calls).toHaveLength(1);
    expect(first.calls[0].entry.job).toBe("maintenance.prune");
  });

  it("is exported from @/shared/lib/jobs", async () => {
    const { enqueueJob } = await load([]);
    const jobs = await import("@/shared/lib/jobs");
    expect(jobs.enqueueJob).toBe(enqueueJob);
  });
});
