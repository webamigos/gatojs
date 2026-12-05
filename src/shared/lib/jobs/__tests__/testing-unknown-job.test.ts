// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { JobMap } from "../define-jobs";
import type { JobEnvelope } from "../envelope";
import { createJobRegistry } from "../registry";
import { JobPayloadError } from "../runtime";
import { createMemoryJobRuntime } from "../testing";

describe("createMemoryJobRuntime: an entry for a job missing from the registry", () => {
  it("drains it as a failed run with a JobPayloadError naming the job and no attempts", async () => {
    const registry = createJobRegistry({
      jobs: [{ module: "invoices", value: {} as unknown as JobMap }],
      schedules: [],
    });
    const runtime = createMemoryJobRuntime({ registry });
    await runtime.enqueue(
      {
        job: "ghost.vanish",
        organizationId: null,
        envelope: {
          v: 1,
          organizationId: null,
          actorUserId: null,
          serviceMode: false,
          cause: null,
          trace: null,
          failedReportedAt: null,
          payload: {},
        } satisfies JobEnvelope,
        keyHash: null,
        coalesceKey: null,
        traceparent: null,
        delayMs: 0,
      },
      {},
    );

    const runs = await runtime.drain();

    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe("failed");
    expect(runs[0].attempts).toBe(0);
    expect(runs[0].error).toBeInstanceOf(JobPayloadError);
    expect((runs[0].error as Error).message).toBe("unknown job ghost.vanish");
  });
});
