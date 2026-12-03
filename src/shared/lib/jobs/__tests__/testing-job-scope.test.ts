// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { trackAudit, type AuditEvent } from "@/shared/lib/audit";
import type { JobContext, JobMap, JobScope } from "../define-jobs";
import { createJobEnqueuer } from "../enqueue";
import { isInJobScope } from "../job-scope";
import { createJobRegistry } from "../registry";
import type { JobOrigin } from "../runtime";
import { createMemoryJobRuntime, createTestJobContext } from "../testing";

type Handler = (payload: unknown, ctx: JobContext<JobScope>) => unknown;

const ORG_A: JobOrigin = {
  organizationId: "org-a",
  actorUserId: "u1",
  serviceMode: false,
};

const SYSTEM_ORIGIN: JobOrigin = {
  organizationId: null,
  actorUserId: null,
  serviceMode: false,
};

function harness(handlers: { organization?: Handler; system?: Handler }) {
  const jobs: Record<string, unknown> = {
    "demo.org-job": {
      scope: "organization",
      payload: z.object({ n: z.number() }),
      attempts: 3,
      run: handlers.organization ?? (() => undefined),
    },
    "demo.system-job": {
      scope: "system",
      payload: z.object({ n: z.number() }),
      attempts: 3,
      run: handlers.system ?? (() => undefined),
    },
  };
  const registry = createJobRegistry({
    jobs: [{ module: "demo", value: jobs as unknown as JobMap }],
    schedules: [],
  });
  const runtime = createMemoryJobRuntime({ registry });
  const enqueueJob = createJobEnqueuer({
    registry: () => registry,
    runtimes: () => [runtime],
  });
  return { runtime, enqueueJob };
}

function recordingSink() {
  const events: AuditEvent[] = [];
  return {
    events,
    sink: async (event: AuditEvent) => {
      events.push(event);
    },
  };
}

describe("memory runtime job scope", () => {
  it("runs an organization handler inside the job scope", async () => {
    const seen: boolean[] = [];
    const { runtime, enqueueJob } = harness({
      organization: () => {
        seen.push(isInJobScope());
      },
    });

    await enqueueJob(ORG_A, "demo.org-job", { n: 1 });
    await runtime.drain();

    expect(seen).toEqual([true]);
  });

  it("runs a system handler inside the job scope", async () => {
    const seen: boolean[] = [];
    const { runtime, enqueueJob } = harness({
      system: () => {
        seen.push(isInJobScope());
      },
    });

    await enqueueJob(SYSTEM_ORIGIN, "demo.system-job", { n: 1 });
    await runtime.drain();

    expect(seen).toEqual([true]);
  });

  it("makes trackAudit from a handler default to SYSTEM", async () => {
    const { events, sink } = recordingSink();
    const { runtime, enqueueJob } = harness({
      organization: async () => {
        await Promise.resolve();
        await trackAudit(
          {
            organizationId: "org-a",
            actorUserId: null,
            action: "demo.done",
            entityType: "demo",
          },
          [sink],
        );
      },
    });

    await enqueueJob(ORG_A, "demo.org-job", { n: 1 });
    await runtime.drain();

    expect(events.map((event) => event.channel)).toEqual(["SYSTEM"]);
  });

  it("keeps an explicit API channel set by a handler", async () => {
    const { events, sink } = recordingSink();
    const { runtime, enqueueJob } = harness({
      system: async () => {
        await trackAudit(
          {
            organizationId: "org-a",
            actorUserId: null,
            action: "demo.done",
            entityType: "demo",
            channel: "API",
          },
          [sink],
        );
      },
    });

    await enqueueJob(SYSTEM_ORIGIN, "demo.system-job", { n: 1 });
    await runtime.drain();

    expect(events.map((event) => event.channel)).toEqual(["API"]);
  });

  it("is not in a job scope again once drain returned", async () => {
    const { runtime, enqueueJob } = harness({});

    await enqueueJob(ORG_A, "demo.org-job", { n: 1 });
    await runtime.drain();

    expect(isInJobScope()).toBe(false);
  });

  it("applies the job scope on every retry attempt", async () => {
    const seen: boolean[] = [];
    const { runtime, enqueueJob } = harness({
      organization: () => {
        seen.push(isInJobScope());
        throw new Error("fail");
      },
    });

    await enqueueJob(ORG_A, "demo.org-job", { n: 1 });
    await runtime.drain();

    expect(seen).toEqual([true, true, true]);
  });
});

describe("job context enqueuedAt", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is the clock at enqueue and does not change on retries", async () => {
    const seen: Date[] = [];
    let attempts = 0;
    const { runtime, enqueueJob } = harness({
      organization: (_payload, ctx) => {
        seen.push(ctx.enqueuedAt);
        attempts += 1;
        vi.setSystemTime(new Date("2026-11-29T10:00:00.000Z"));
        if (attempts < 3) {
          throw new Error("retry");
        }
      },
    });
    vi.setSystemTime(new Date("2026-11-28T10:00:00.000Z"));

    await enqueueJob(ORG_A, "demo.org-job", { n: 1 });
    vi.setSystemTime(new Date("2026-11-30T10:00:00.000Z"));
    await runtime.drain();

    expect(seen.map((value) => value.toISOString())).toEqual([
      "2026-11-28T10:00:00.000Z",
      "2026-11-28T10:00:00.000Z",
      "2026-11-28T10:00:00.000Z",
    ]);
  });

  it("is a Date on a system job context", async () => {
    const seen: unknown[] = [];
    const { runtime, enqueueJob } = harness({
      system: (_payload, ctx) => {
        seen.push(ctx.enqueuedAt);
      },
    });
    vi.setSystemTime(new Date("2026-01-02T03:04:05.000Z"));

    await enqueueJob(SYSTEM_ORIGIN, "demo.system-job", { n: 1 });
    await runtime.drain();

    expect(seen[0]).toBeInstanceOf(Date);
    expect((seen[0] as Date).toISOString()).toBe("2026-01-02T03:04:05.000Z");
  });
});

describe("createTestJobContext enqueuedAt", () => {
  it("uses the given enqueuedAt", () => {
    const ctx = createTestJobContext({
      organizationId: "org-a",
      enqueuedAt: new Date("2026-11-28T10:00:00.000Z"),
    });

    expect(ctx.enqueuedAt.toISOString()).toBe("2026-11-28T10:00:00.000Z");
  });

  it("defaults enqueuedAt to a Date", () => {
    const ctx = createTestJobContext();

    expect(ctx.enqueuedAt).toBeInstanceOf(Date);
  });
});
