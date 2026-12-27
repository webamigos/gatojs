// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import type { JobMap } from "@/shared/lib/jobs/define-jobs";
import { createJobRegistry } from "@/shared/lib/jobs/registry";
import {
  JobPayloadError,
  type JobOrigin,
  type JobRuntime,
} from "@/shared/lib/jobs/runtime";
import { createJobEnqueuer } from "@/shared/lib/jobs/enqueue";
import { createMemoryJobRuntime } from "@/shared/lib/jobs/testing";

const database = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $executeRaw: vi.fn(),
  jobOutbox: { createManyAndReturn: vi.fn(), findFirstOrThrow: vi.fn() },
}));

vi.mock("@/shared/lib/prisma", () => ({ prisma: database }));

import { jobRuntime } from "../job-runtime";

const ORG_1: JobOrigin = {
  organizationId: "org-1",
  actorUserId: "user-1",
  serviceMode: false,
};

const ORG_2: JobOrigin = {
  organizationId: "org-2",
  actorUserId: "user-2",
  serviceMode: false,
};

const SYSTEM: JobOrigin = {
  organizationId: null,
  actorUserId: null,
  serviceMode: false,
  reason: "probe test",
};

function registry() {
  return createJobRegistry({
    jobs: [
      {
        module: "jobs",
        value: {
          "jobs.fixture-report": {
            scope: "organization",
            payload: z.object({ note: z.string().optional() }),
            run: () => undefined,
          },
          "jobs.outbox-prune": {
            scope: "system",
            payload: z.object({}),
            run: () => undefined,
          },
        } as unknown as JobMap,
      },
    ],
    schedules: [],
  });
}

function outboxWriter() {
  return {
    jobOutbox: {
      createManyAndReturn: vi.fn(async () => [{ id: "row-1" }]),
    },
    $executeRaw: vi.fn(async () => 0),
  };
}

function enqueuerOver(runtime: JobRuntime) {
  const jobs = registry();
  return createJobEnqueuer({ registry: () => jobs, runtimes: () => [runtime] });
}

function memoryEnqueuer() {
  const jobs = registry();
  const runtime = createMemoryJobRuntime({ registry: jobs });
  return createJobEnqueuer({ registry: () => jobs, runtimes: () => [runtime] });
}

let recorded: { kind: string; data: unknown }[];

beforeEach(() => {
  recorded = [];
  database.$transaction.mockReset();
  database.$transaction.mockImplementation(
    async (run: (client: unknown) => unknown) => run(outboxWriter()),
  );
  installDevtoolsSink(
    { record: (kind, data) => recorded.push({ kind, data }) },
    () => undefined,
  );
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("enqueue probe: via", () => {
  it("records a direct enqueue when the memory runtime takes the job", async () => {
    await memoryEnqueuer()(ORG_1, "jobs.fixture-report", {}, {});

    expect(recorded).toStrictEqual([
      {
        kind: "jobs.enqueue",
        data: {
          job: "jobs.fixture-report",
          organizationId: "org-1",
          via: "direct",
          deduplicationId: null,
        },
      },
    ]);
  });

  it("records an outbox enqueue when the jobs runtime writes the row in the caller's transaction", async () => {
    const result = await enqueuerOver(jobRuntime)(
      ORG_1,
      "jobs.fixture-report",
      {},
      { tx: outboxWriter() },
    );

    expect(result).toStrictEqual({ outboxId: "row-1", duplicate: false });
    expect(recorded).toStrictEqual([
      {
        kind: "jobs.enqueue",
        data: {
          job: "jobs.fixture-report",
          organizationId: "org-1",
          via: "outbox",
          deduplicationId: null,
        },
      },
    ]);
  });

  it("records an outbox enqueue when the jobs runtime opens its own transaction", async () => {
    const result = await enqueuerOver(jobRuntime)(
      ORG_2,
      "jobs.fixture-report",
      {},
    );

    expect(result).toStrictEqual({ outboxId: "row-1", duplicate: false });
    expect(recorded).toStrictEqual([
      {
        kind: "jobs.enqueue",
        data: {
          job: "jobs.fixture-report",
          organizationId: "org-2",
          via: "outbox",
          deduplicationId: null,
        },
      },
    ]);
  });
});

describe("enqueue probe: runtime without a via", () => {
  it("records an outbox enqueue for a custom runtime that declares no via", async () => {
    const custom: JobRuntime = {
      enqueue: async () => ({ outboxId: "custom-1", duplicate: false }),
    };

    await enqueuerOver(custom)(ORG_1, "jobs.fixture-report", {});

    expect(recorded).toStrictEqual([
      {
        kind: "jobs.enqueue",
        data: {
          job: "jobs.fixture-report",
          organizationId: "org-1",
          via: "outbox",
          deduplicationId: null,
        },
      },
    ]);
  });
});

describe("enqueue probe: record contents", () => {
  it("records the job key and never the payload", async () => {
    await memoryEnqueuer()(
      ORG_1,
      "jobs.fixture-report",
      { note: "payload-text-123" },
      { jobKey: "report-42" },
    );

    expect(recorded).toStrictEqual([
      {
        kind: "jobs.enqueue",
        data: {
          job: "jobs.fixture-report",
          organizationId: "org-1",
          via: "direct",
          deduplicationId: "report-42",
        },
      },
    ]);
    expect(JSON.stringify(recorded)).not.toContain("payload-text-123");
  });

  it("records one entry per enqueue, each with its own organization", async () => {
    const enqueue = memoryEnqueuer();

    await enqueue(ORG_1, "jobs.fixture-report", {});
    await enqueue(ORG_2, "jobs.fixture-report", {});

    expect(
      recorded.map(({ kind, data }) => [
        kind,
        (data as { organizationId: string }).organizationId,
      ]),
    ).toStrictEqual([
      ["jobs.enqueue", "org-1"],
      ["jobs.enqueue", "org-2"],
    ]);
  });

  it("records a system job enqueue without an organization", async () => {
    await memoryEnqueuer()(SYSTEM, "jobs.outbox-prune", {}, {});

    expect(recorded).toHaveLength(1);
    expect(recorded[0].data).toMatchObject({
      job: "jobs.outbox-prune",
      via: "direct",
      deduplicationId: null,
    });
  });
});

describe("enqueue probe: result", () => {
  it("returns the same result with a sink as without one", async () => {
    const withSink = await enqueuerOver(jobRuntime)(
      ORG_1,
      "jobs.fixture-report",
      {},
      { tx: outboxWriter() },
    );
    removeDevtoolsSink();
    const withoutSink = await enqueuerOver(jobRuntime)(
      ORG_1,
      "jobs.fixture-report",
      {},
      { tx: outboxWriter() },
    );

    expect(withSink).toStrictEqual({ outboxId: "row-1", duplicate: false });
    expect(withoutSink).toStrictEqual({ outboxId: "row-1", duplicate: false });
    expect(recorded).toHaveLength(1);
  });

  it("records nothing and enqueues normally when no sink is installed", async () => {
    removeDevtoolsSink();

    const result = await memoryEnqueuer()(ORG_1, "jobs.fixture-report", {});

    expect(result).toMatchObject({ duplicate: false });
    expect(recorded).toStrictEqual([]);
  });

  it("still enqueues when the sink throws while recording", async () => {
    removeDevtoolsSink();
    installDevtoolsSink(
      {
        record: () => {
          throw new Error("sink exploded");
        },
      },
      () => undefined,
    );

    const result = await enqueuerOver(jobRuntime)(
      ORG_1,
      "jobs.fixture-report",
      {},
      { tx: outboxWriter() },
    );

    expect(result).toStrictEqual({ outboxId: "row-1", duplicate: false });
  });
});

describe("enqueue probe: failures record nothing", () => {
  it("records nothing and rethrows when the runtime rejects", async () => {
    const failing: JobRuntime = {
      enqueue: async () => {
        throw new Error("outbox unavailable");
      },
    };

    await expect(
      enqueuerOver(failing)(ORG_1, "jobs.fixture-report", {}),
    ).rejects.toThrow("outbox unavailable");

    expect(recorded).toStrictEqual([]);
  });

  it("records nothing when the jobs runtime refuses a foreign transaction client", async () => {
    await expect(
      enqueuerOver(jobRuntime)(
        ORG_1,
        "jobs.fixture-report",
        {},
        { tx: { notAClient: true } },
      ),
    ).rejects.toThrow("tx must be a Prisma transaction client");

    expect(recorded).toStrictEqual([]);
  });

  it("records nothing for an unknown job", async () => {
    await expect(
      memoryEnqueuer()(ORG_1, "jobs.does-not-exist", {}),
    ).rejects.toBeInstanceOf(JobPayloadError);

    expect(recorded).toStrictEqual([]);
  });

  it("records nothing for a payload that does not match the job", async () => {
    await expect(
      memoryEnqueuer()(ORG_1, "jobs.fixture-report", { note: 5 }),
    ).rejects.toBeInstanceOf(JobPayloadError);

    expect(recorded).toStrictEqual([]);
  });

  it("records nothing when an organization job gets a system origin", async () => {
    await expect(
      memoryEnqueuer()(SYSTEM, "jobs.fixture-report", {}),
    ).rejects.toBeInstanceOf(JobPayloadError);

    expect(recorded).toStrictEqual([]);
  });
});
