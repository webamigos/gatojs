import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));

import { createJobEnqueuer, type EnqueueJob } from "@/shared/lib/jobs/enqueue";
import { createJobRegistry } from "@/shared/lib/jobs/registry";
import type { JobMap } from "@/shared/lib/jobs/define-jobs";
import type { JobRuntime } from "@/shared/lib/jobs/runtime";
import { createMemoryJobRuntime } from "@/shared/lib/jobs/testing";
import type { ModuleEntry } from "@/shared/lib/modules/gato-config";
import { coreEvents } from "../core-events";
import { EventError, isQueuedSubscriber } from "../define-events";
import { createEventBus } from "../event-bus";

const ORIGIN = { organizationId: "org-a", actorUserId: "u7" };
const SERVICE_ORIGIN = {
  organizationId: "org-a",
  actorUserId: "u7",
  serviceMode: true,
};

const UPLOAD_EVENTS = [
  {
    module: "uploads",
    value: {
      "uploads.deleted": z.object({ uploadId: z.string() }),
    },
  },
];

const CLEANUP_JOBS: ModuleEntry<JobMap> = {
  module: "invoices",
  value: {
    "invoices.cleanup": {
      scope: "organization",
      payload: z.object({ uploadId: z.string() }),
      run: () => undefined,
    },
  },
} as unknown as ModuleEntry<JobMap>;

function queued(
  id: string,
  extra: Record<string, unknown> = {},
  job = "invoices.cleanup",
) {
  return {
    id,
    queued: {
      job,
      payload: (event: { payload: { uploadId: string } }) => ({
        uploadId: event.payload.uploadId,
      }),
      ...extra,
    },
  };
}

function oneEvent(entry: unknown, enqueueJob?: EnqueueJob) {
  return createEventBus({
    core: coreEvents,
    events: UPLOAD_EVENTS as unknown as Parameters<
      typeof createEventBus
    >[0]["events"],
    subscribers: [
      { module: "invoices", value: { "uploads.deleted": entry } },
    ] as unknown as Parameters<typeof createEventBus>[0]["subscribers"],
    enqueueJob,
  });
}

function memoryEnqueuer() {
  const registry = createJobRegistry({
    jobs: [CLEANUP_JOBS],
    schedules: [],
  });
  const runtime = createMemoryJobRuntime({ registry });
  const enqueueJob = createJobEnqueuer({
    registry: () => registry,
    runtimes: () => [runtime],
  });
  return { runtime, enqueueJob };
}

function spyEnqueue() {
  return vi.fn<EnqueueJob>(async () => ({
    outboxId: "outbox-1",
    duplicate: false,
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("isQueuedSubscriber", () => {
  it("rozpoznaje subskrybenta z queued", () => {
    expect(
      isQueuedSubscriber(
        queued("invoices.cleanup-upload") as unknown as Parameters<
          typeof isQueuedSubscriber
        >[0],
      ),
    ).toBe(true);
  });

  it("odrzuca subskrybenta z run", () => {
    expect(
      isQueuedSubscriber({ id: "invoices.plain", run: () => undefined }),
    ).toBe(false);
  });
});

describe("subskrybent queued: wiersz outboxa", () => {
  it("uploads.deleted zapisuje jeden wiersz z organizacją, aktorem i trybem serwisowym zdarzenia", async () => {
    const { runtime, enqueueJob } = memoryEnqueuer();
    const bus = oneEvent(queued("invoices.cleanup-upload"), enqueueJob);

    await bus.emit(SERVICE_ORIGIN, "uploads.deleted", { uploadId: "up1" });

    expect(runtime.entries).toHaveLength(1);
    expect(runtime.entries[0]).toMatchObject({
      job: "invoices.cleanup",
      organizationId: "org-a",
      envelope: {
        organizationId: "org-a",
        actorUserId: "u7",
        serviceMode: true,
        payload: { uploadId: "up1" },
      },
    });
  });

  it("zdarzenie bez trybu serwisowego daje serviceMode false, a bez aktora actorUserId null", async () => {
    const { runtime, enqueueJob } = memoryEnqueuer();
    const bus = oneEvent(queued("invoices.cleanup-upload"), enqueueJob);

    await bus.emit(
      { organizationId: "org-b", actorUserId: null },
      "uploads.deleted",
      {
        uploadId: "up1",
      },
    );

    expect(runtime.entries[0]?.envelope).toMatchObject({
      organizationId: "org-b",
      actorUserId: null,
      serviceMode: false,
    });
  });

  it("organizacja pochodzi ze zdarzenia, nie z payloadu zwracanego przez subskrybenta", async () => {
    const { runtime, enqueueJob } = memoryEnqueuer();
    const bus = oneEvent(
      queued("invoices.cleanup-upload", {
        payload: () => ({ uploadId: "up1", organizationId: "org-evil" }),
      }),
      enqueueJob,
    );

    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" });

    expect(runtime.entries).toHaveLength(1);
    expect(runtime.entries[0]?.organizationId).toBe("org-a");
    expect(runtime.entries[0]?.envelope.organizationId).toBe("org-a");
  });

  it("two identical changes write two rows", async () => {
    const { runtime, enqueueJob } = memoryEnqueuer();
    const bus = oneEvent(queued("invoices.cleanup-upload"), enqueueJob);

    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" });
    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" });

    expect(runtime.entries.map((entry) => entry.envelope.payload)).toEqual([
      { uploadId: "up1" },
      { uploadId: "up1" },
    ]);
  });

  it("a declared jobKey still leaves one row for two identical changes", async () => {
    const { runtime, enqueueJob } = memoryEnqueuer();
    const bus = oneEvent(
      queued("invoices.cleanup-upload", { jobKey: () => "cleanup-up1" }),
      enqueueJob,
    );

    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" });
    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" });

    expect(runtime.entries.map((entry) => entry.envelope.payload)).toEqual([
      { uploadId: "up1" },
    ]);
  });

  it("dwa zdarzenia z różnymi payloadami dają dwa wiersze", async () => {
    const { runtime, enqueueJob } = memoryEnqueuer();
    const bus = oneEvent(queued("invoices.cleanup-upload"), enqueueJob);

    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" });
    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up2" });

    expect(runtime.entries.map((entry) => entry.envelope.payload)).toEqual([
      { uploadId: "up1" },
      { uploadId: "up2" },
    ]);
  });

  it("dwóch subskrybentów tego samego zdarzenia i joba z takim samym payloadem zapisuje dwa wiersze", async () => {
    const { runtime, enqueueJob } = memoryEnqueuer();
    const bus = oneEvent(
      [queued("invoices.first"), queued("invoices.second")],
      enqueueJob,
    );

    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" });

    expect(runtime.entries).toHaveLength(2);
  });
});

describe("subskrybent queued: wywołanie enqueueJob", () => {
  it("przekazuje pochodzenie zdarzenia, nazwę joba i payload", async () => {
    const enqueueJob = spyEnqueue();
    const bus = oneEvent(queued("invoices.cleanup-upload"), enqueueJob);

    await bus.emit(SERVICE_ORIGIN, "uploads.deleted", { uploadId: "up1" });

    expect(enqueueJob).toHaveBeenCalledTimes(1);
    expect(enqueueJob).toHaveBeenCalledWith(
      { organizationId: "org-a", actorUserId: "u7", serviceMode: true },
      "invoices.cleanup",
      { uploadId: "up1" },
      { jobKey: expect.any(String) },
    );
  });

  it("two emits with the same payload get two different default keys", async () => {
    const enqueueJob = spyEnqueue();
    const bus = oneEvent(queued("invoices.cleanup-upload"), enqueueJob);

    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" });
    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" });

    const [first, second] = enqueueJob.mock.calls.map(
      ([, , , options]) => options?.jobKey,
    );
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toBe(second);
  });

  it("two emits with different payloads get two different default keys", async () => {
    const enqueueJob = spyEnqueue();
    const bus = oneEvent(queued("invoices.cleanup-upload"), enqueueJob);

    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" });
    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up2" });

    const [first, second] = enqueueJob.mock.calls.map(
      ([, , , options]) => options?.jobKey,
    );
    expect(first).not.toBe(second);
  });

  it("domyślny jobKey różni się dla różnych identyfikatorów subskrybenta", async () => {
    const enqueueJob = spyEnqueue();
    const bus = oneEvent(
      [queued("invoices.first"), queued("invoices.second")],
      enqueueJob,
    );

    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" });

    const [first, second] = enqueueJob.mock.calls.map(
      ([, , , options]) => options?.jobKey,
    );
    expect(enqueueJob).toHaveBeenCalledTimes(2);
    expect(first).not.toBe(second);
  });

  it("jobKey zadeklarowany przez subskrybenta zastępuje domyślny", async () => {
    const enqueueJob = spyEnqueue();
    const bus = oneEvent(
      queued("invoices.cleanup-upload", {
        jobKey: (event: { payload: { uploadId: string } }) =>
          `cleanup-${event.payload.uploadId}`,
      }),
      enqueueJob,
    );

    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" });

    expect(enqueueJob).toHaveBeenCalledWith(
      expect.anything(),
      "invoices.cleanup",
      { uploadId: "up1" },
      { jobKey: "cleanup-up1" },
    );
  });
});

describe("subskrybent queued: kolejność i błędy", () => {
  it("jest dostarczany w kolejności rejestru razem ze zwykłymi subskrybentami", async () => {
    const log: string[] = [];
    const enqueueJob = vi.fn<EnqueueJob>(async () => {
      log.push("queued");
      return { outboxId: "o", duplicate: false };
    });
    const bus = oneEvent(
      [
        { id: "invoices.a-plain", run: () => void log.push("a") },
        queued("invoices.b-queued"),
        { id: "invoices.c-plain", run: () => void log.push("c") },
      ],
      enqueueJob,
    );

    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" });

    expect(log).toEqual(["a", "queued", "c"]);
  });

  it("odrzucony enqueueJob jest logowany jako błąd subskrybenta i emit się kończy", async () => {
    const failure = new Error("insert failed");
    const enqueueJob = vi.fn<EnqueueJob>(async () => {
      throw failure;
    });
    const bus = oneEvent(queued("invoices.cleanup-upload"), enqueueJob);

    await expect(
      bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" }),
    ).resolves.toEqual({ afterCommit: expect.any(Function) });

    expect(mockLogger.error).toHaveBeenCalledWith(
      "Event subscriber failed",
      expect.objectContaining({
        event: "uploads.deleted",
        subscriber: "invoices.cleanup-upload",
        error: failure,
      }),
    );
  });

  it("błąd wstawienia do outboxa w runtime jest logowany, a emit się kończy", async () => {
    const registry = createJobRegistry({ jobs: [CLEANUP_JOBS], schedules: [] });
    const failure = new Error("outbox insert failed");
    const runtime: JobRuntime = {
      enqueue: async () => {
        throw failure;
      },
    } as unknown as JobRuntime;
    const enqueueJob = createJobEnqueuer({
      registry: () => registry,
      runtimes: () => [runtime],
    });
    const bus = oneEvent(queued("invoices.cleanup-upload"), enqueueJob);

    await expect(
      bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" }),
    ).resolves.toEqual({ afterCommit: expect.any(Function) });

    expect(mockLogger.error).toHaveBeenCalledWith(
      "Event subscriber failed",
      expect.objectContaining({
        subscriber: "invoices.cleanup-upload",
        error: failure,
      }),
    );
  });

  it("brak enqueueJob jest logowany jako błąd subskrybenta i emit się kończy", async () => {
    const bus = oneEvent(queued("invoices.cleanup-upload"));

    await expect(
      bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" }),
    ).resolves.toEqual({ afterCommit: expect.any(Function) });

    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "Event subscriber failed",
      expect.objectContaining({
        event: "uploads.deleted",
        subscriber: "invoices.cleanup-upload",
      }),
    );
  });

  it("brak runtime jobów jest logowany, a emit się kończy", async () => {
    const registry = createJobRegistry({ jobs: [CLEANUP_JOBS], schedules: [] });
    const enqueueJob = createJobEnqueuer({
      registry: () => registry,
      runtimes: () => [],
    });
    const bus = oneEvent(queued("invoices.cleanup-upload"), enqueueJob);

    await expect(
      bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" }),
    ).resolves.toEqual({ afterCommit: expect.any(Function) });

    expect(mockLogger.error).toHaveBeenCalledWith(
      "Event subscriber failed",
      expect.objectContaining({ subscriber: "invoices.cleanup-upload" }),
    );
  });

  it("payload niezgodny ze schematem joba jest logowany i nie zapisuje wiersza", async () => {
    const { runtime, enqueueJob } = memoryEnqueuer();
    const bus = oneEvent(
      queued("invoices.cleanup-upload", { payload: () => ({ uploadId: 5 }) }),
      enqueueJob,
    );

    await expect(
      bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" }),
    ).resolves.toEqual({ afterCommit: expect.any(Function) });

    expect(runtime.entries).toHaveLength(0);
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
  });

  it("funkcja payload, która rzuca, jest logowana, a kolejni subskrybenci się wykonują", async () => {
    const log: string[] = [];
    const enqueueJob = spyEnqueue();
    const bus = oneEvent(
      [
        queued("invoices.a-queued", {
          payload: () => {
            throw new Error("payload failed");
          },
        }),
        { id: "invoices.b-plain", run: () => void log.push("b") },
      ],
      enqueueJob,
    );

    await expect(
      bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" }),
    ).resolves.toEqual({ afterCommit: expect.any(Function) });

    expect(enqueueJob).not.toHaveBeenCalled();
    expect(log).toEqual(["b"]);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "Event subscriber failed",
      expect.objectContaining({ subscriber: "invoices.a-queued" }),
    );
  });

  it("nieudany subskrybent queued nie blokuje kolejnych subskrybentów", async () => {
    const log: string[] = [];
    const enqueueJob = vi.fn<EnqueueJob>(async () => {
      throw new Error("down");
    });
    const bus = oneEvent(
      [
        queued("invoices.a-queued"),
        { id: "invoices.b-plain", run: () => void log.push("b") },
        queued("invoices.c-queued"),
      ],
      enqueueJob,
    );

    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" });

    expect(log).toEqual(["b"]);
    expect(enqueueJob).toHaveBeenCalledTimes(2);
    expect(mockLogger.error).toHaveBeenCalledTimes(2);
  });
});

describe("subskrybent queued bez enqueueJob", () => {
  it("loguje EventError z identyfikatorem subskrybenta", async () => {
    const bus = oneEvent(queued("invoices.cleanup-upload"));

    await bus.emit(ORIGIN, "uploads.deleted", { uploadId: "up1" });

    const [, context] = mockLogger.error.mock.calls[0] as [
      string,
      { error: Error },
    ];
    expect(context.error).toBeInstanceOf(EventError);
    expect(context.error.message).toBe(
      "no job enqueuer for queued subscriber invoices.cleanup-upload",
    );
  });
});
