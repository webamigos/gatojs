// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "@gatojs/observability";
import { buildEnvelope } from "@/shared/lib/jobs";
import { createJobContext, type ContextJob } from "../job-context";

const LOG: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

function build(job: Partial<ContextJob>) {
  return createJobContext({
    job: {
      id: "job-1",
      name: "demo.job",
      attemptsMade: 0,
      opts: {},
      updateProgress: async () => undefined,
      ...job,
    },
    envelope: buildEnvelope(
      { organizationId: "org-a", actorUserId: null, serviceMode: false },
      {},
      { trace: null, cause: null },
    ),
    timezone: "UTC",
    log: LOG,
    enqueueJob: async () => ({ outboxId: "o", duplicate: false }),
    signal: new AbortController().signal,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createJobContext enqueuedAt", () => {
  it("is the job timestamp", () => {
    const ctx = build({ timestamp: 1764324000000 });

    expect(ctx.enqueuedAt).toEqual(new Date("2025-11-28T10:00:00.000Z"));
  });

  it("is the same on every attempt", () => {
    const first = build({ timestamp: 1764324000000, attemptsMade: 0 });
    const third = build({ timestamp: 1764324000000, attemptsMade: 2 });

    expect(third.enqueuedAt).toEqual(first.enqueuedAt);
  });

  it("falls back to the current time when the job has no timestamp", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-02T03:04:05.000Z"));

    const ctx = build({});

    expect(ctx.enqueuedAt).toEqual(new Date("2026-01-02T03:04:05.000Z"));
  });
});
