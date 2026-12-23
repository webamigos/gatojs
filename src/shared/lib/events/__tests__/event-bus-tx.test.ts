// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { JobPayloadError } from "@/shared/lib/jobs";
import type { EnqueueJob } from "@/shared/lib/jobs/enqueue";
import { EventError, userEvent, type EventOrigin } from "../define-events";
import { createEventBus, type EventBus } from "../event-bus";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const DELETED = "uploads.deleted";
const PROFILE = "account.profile-updated";

const ORIGIN: EventOrigin = {
  organizationId: "org-1",
  actorUserId: "u-1",
  serviceMode: true,
  impersonatedBy: null,
};
const USER_ORIGIN: EventOrigin = {
  organizationId: null,
  actorUserId: "u-1",
  impersonatedBy: "a-1",
};
const TX = { client: "tx-1" };

const timeline: string[] = [];
const received: unknown[] = [];

function plain(id: string) {
  return {
    id,
    run: (event: unknown) => {
      timeline.push(id);
      received.push(event);
    },
  };
}

function queued(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    queued: {
      job: "probe.record",
      payload: () => ({ subject: "s-1" }),
      ...extra,
    },
  };
}

function spyEnqueue() {
  return vi.fn<EnqueueJob>(async () => {
    timeline.push("enqueue");
    return { outboxId: "outbox-1", duplicate: false };
  });
}

function jobKeys(enqueueJob: ReturnType<typeof spyEnqueue>) {
  return enqueueJob.mock.calls.map(([, , , options]) => options?.jobKey);
}

function busWith(
  event: string,
  subscribers: unknown,
  enqueueJob?: EnqueueJob,
): EventBus {
  return createEventBus({
    core: {
      [DELETED]: z.object({ uploadId: z.string() }),
      [PROFILE]: userEvent(
        z.object({ userId: z.string(), fields: z.array(z.string()) }),
      ),
    },
    events: [],
    subscribers: [
      { module: "probe", value: { [event]: subscribers } },
    ] as unknown as Parameters<typeof createEventBus>[0]["subscribers"],
    enqueueJob,
  });
}

beforeEach(() => {
  timeline.length = 0;
  received.length = 0;
  mockLogger.error.mockReset();
  removeDevtoolsSink();
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("emit with tx: queued subscribers", () => {
  it("enqueues through the transaction with the event's origin, the job payload and the subscriber's key", async () => {
    const enqueueJob = spyEnqueue();
    const bus = busWith(
      DELETED,
      queued("probe.queued", { jobKey: () => "deleted-up-1" }),
      enqueueJob,
    );

    await bus.emit(ORIGIN, DELETED, { uploadId: "up-1" }, { tx: TX });

    expect(enqueueJob.mock.calls).toStrictEqual([
      [
        { organizationId: "org-1", actorUserId: "u-1", serviceMode: true },
        "probe.record",
        { subject: "s-1" },
        { tx: { client: "tx-1" }, jobKey: "deleted-up-1" },
      ],
    ]);
    expect(enqueueJob.mock.calls[0]?.[3]?.tx).toBe(TX);
  });

  it("passes the transaction to every queued subscriber, each with its own key", async () => {
    const enqueueJob = spyEnqueue();
    const bus = busWith(
      DELETED,
      [queued("probe.first"), queued("probe.second")],
      enqueueJob,
    );

    await bus.emit(ORIGIN, DELETED, { uploadId: "up-1" }, { tx: TX });

    expect(enqueueJob.mock.calls.map(([, , , options]) => options?.tx)).toEqual(
      [{ client: "tx-1" }, { client: "tx-1" }],
    );
    const [first, second] = jobKeys(enqueueJob);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toBe(second);
  });

  it("two identical organization events in one transaction get two different default keys", async () => {
    const enqueueJob = spyEnqueue();
    const bus = busWith(DELETED, queued("probe.queued"), enqueueJob);

    await bus.emit(ORIGIN, DELETED, { uploadId: "up-1" }, { tx: TX });
    await bus.emit(ORIGIN, DELETED, { uploadId: "up-1" }, { tx: TX });

    const [first, second] = jobKeys(enqueueJob);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toBe(second);
  });

  it("resolves only after the enqueue has settled", async () => {
    const enqueueJob = vi.fn<EnqueueJob>(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      timeline.push("inserted");
      return { outboxId: "outbox-1", duplicate: false };
    });
    const bus = busWith(DELETED, queued("probe.queued"), enqueueJob);

    await bus.emit(ORIGIN, DELETED, { uploadId: "up-1" }, { tx: TX });
    timeline.push("emitted");

    expect(timeline).toEqual(["inserted", "emitted"]);
  });

  it("a user event enqueues its system job through the transaction without an organization", async () => {
    const enqueueJob = spyEnqueue();
    const bus = busWith(
      PROFILE,
      queued("probe.queued", { jobKey: () => "profile-u-1" }),
      enqueueJob,
    );

    await bus.emit(
      USER_ORIGIN,
      PROFILE,
      { userId: "u-1", fields: ["name"] },
      { tx: TX },
    );

    expect(enqueueJob.mock.calls).toStrictEqual([
      [
        { organizationId: null, actorUserId: "u-1", serviceMode: false },
        "probe.record",
        { subject: "s-1" },
        { tx: { client: "tx-1" }, jobKey: "profile-u-1" },
      ],
    ]);
  });

  it("two identical user events in one transaction get two different default keys", async () => {
    const enqueueJob = spyEnqueue();
    const bus = busWith(PROFILE, queued("probe.queued"), enqueueJob);
    const payload = { userId: "u-1", fields: ["name"] };

    await bus.emit(USER_ORIGIN, PROFILE, payload, { tx: TX });
    await bus.emit(USER_ORIGIN, PROFILE, payload, { tx: TX });

    const [first, second] = jobKeys(enqueueJob);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toBe(second);
  });
});

describe("emit with tx: plain subscribers", () => {
  it("run only when afterCommit is called, whatever their place in the registry", async () => {
    const bus = busWith(
      DELETED,
      [plain("probe.a"), queued("probe.b"), plain("probe.c")],
      spyEnqueue(),
    );

    const { afterCommit } = await bus.emit(
      ORIGIN,
      DELETED,
      { uploadId: "up-1" },
      { tx: TX },
    );

    expect(timeline).toEqual(["enqueue"]);
    await afterCommit();
    expect(timeline).toEqual(["enqueue", "probe.a", "probe.c"]);
  });

  it("run once when afterCommit is called twice, one after the other or together", async () => {
    const bus = busWith(DELETED, plain("probe.a"));

    const first = await bus.emit(
      ORIGIN,
      DELETED,
      { uploadId: "up-1" },
      { tx: TX },
    );
    await first.afterCommit();
    await first.afterCommit();
    expect(timeline).toEqual(["probe.a"]);

    const second = await bus.emit(
      ORIGIN,
      DELETED,
      { uploadId: "up-2" },
      { tx: TX },
    );
    await Promise.all([second.afterCommit(), second.afterCommit()]);
    expect(timeline).toEqual(["probe.a", "probe.a"]);
  });

  it("receive the frozen envelope the queued subscribers saw", async () => {
    const seenByQueued: unknown[] = [];
    const bus = busWith(
      DELETED,
      [
        queued("probe.queued", {
          payload: (event: unknown) => {
            seenByQueued.push(event);
            return { subject: "s-1" };
          },
        }),
        plain("probe.plain"),
      ],
      spyEnqueue(),
    );
    const payload = { uploadId: "up-1" };

    const { afterCommit } = await bus.emit(ORIGIN, DELETED, payload, {
      tx: TX,
    });
    payload.uploadId = "changed-later";
    await afterCommit();

    expect(received).toStrictEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "uploads.deleted",
        scope: "organization",
        organizationId: "org-1",
        actorUserId: "u-1",
        serviceMode: true,
        impersonatedBy: null,
        payload: { uploadId: "up-1" },
      },
    ]);
    expect(Object.isFrozen(received[0])).toBe(true);
    expect(received[0]).toBe(seenByQueued[0]);
  });

  it("a failing plain subscriber is logged, the next one runs and afterCommit resolves", async () => {
    const failure = new Error("mail down");
    const bus = busWith(DELETED, [
      {
        id: "probe.a",
        run: () => {
          throw failure;
        },
      },
      plain("probe.b"),
    ]);

    const { afterCommit } = await bus.emit(
      ORIGIN,
      DELETED,
      { uploadId: "up-1" },
      { tx: TX },
    );
    expect(mockLogger.error).not.toHaveBeenCalled();
    await expect(afterCommit()).resolves.toBeUndefined();

    expect(timeline).toEqual(["probe.b"]);
    expect(mockLogger.error.mock.calls).toStrictEqual([
      [
        "Event subscriber failed",
        {
          event: "uploads.deleted",
          subscriber: "probe.a",
          module: "probe",
          organizationId: "org-1",
          error: failure,
        },
      ],
    ]);
  });

  it("a plain subscriber that emits the same event in a transaction again stops after 8 runs", async () => {
    let runs = 0;
    const bus: EventBus = busWith(DELETED, {
      id: "probe.again",
      run: async () => {
        runs += 1;
        if (runs < 20) {
          const nested = await bus.emit(
            ORIGIN,
            DELETED,
            { uploadId: "up-1" },
            { tx: TX },
          );
          await nested.afterCommit();
        }
      },
    });

    const { afterCommit } = await bus.emit(
      ORIGIN,
      DELETED,
      { uploadId: "up-1" },
      { tx: TX },
    );
    await afterCommit();

    expect(runs).toBe(8);
  });
});

describe("emit with tx: failures reach the emitter", () => {
  it("a failing enqueue rejects the emit with the same error and runs no plain subscriber", async () => {
    const failure = new JobPayloadError("payload does not match probe.record");
    const enqueueJob = vi.fn<EnqueueJob>(async () => {
      throw failure;
    });
    const bus = busWith(
      DELETED,
      [plain("probe.a"), queued("probe.b"), plain("probe.c")],
      enqueueJob,
    );

    await expect(
      bus.emit(ORIGIN, DELETED, { uploadId: "up-1" }, { tx: TX }),
    ).rejects.toBe(failure);

    expect(enqueueJob).toHaveBeenCalledTimes(1);
    expect(timeline).toEqual([]);
  });

  it("a queued subscriber whose payload function throws rejects the emit", async () => {
    const failure = new Error("payload failed");
    const enqueueJob = spyEnqueue();
    const bus = busWith(
      DELETED,
      queued("probe.queued", {
        payload: () => {
          throw failure;
        },
      }),
      enqueueJob,
    );

    await expect(
      bus.emit(ORIGIN, DELETED, { uploadId: "up-1" }, { tx: TX }),
    ).rejects.toBe(failure);

    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it("a missing enqueuer rejects the emit with an EventError naming the subscriber", async () => {
    const bus = busWith(DELETED, queued("probe.queued"));

    await expect(
      bus.emit(ORIGIN, DELETED, { uploadId: "up-1" }, { tx: TX }),
    ).rejects.toThrow(
      new EventError("no job enqueuer for queued subscriber probe.queued"),
    );
  });

  it.each([
    [
      "a user origin on an organization event",
      USER_ORIGIN,
      { uploadId: "up-1" },
    ],
    ["an invalid payload", ORIGIN, { uploadId: 5 }],
  ])("%s enqueues nothing", async (_case, origin, payload) => {
    const enqueueJob = spyEnqueue();
    const bus = busWith(DELETED, queued("probe.queued"), enqueueJob);

    await expect(
      bus.emit(origin, DELETED, payload, { tx: TX }),
    ).rejects.toBeInstanceOf(EventError);

    expect(enqueueJob).not.toHaveBeenCalled();
  });
});

describe("emit without tx", () => {
  it.each([
    ["no options", undefined],
    ["empty options", {}],
  ])(
    "with %s delivers to everyone at once in registry order and afterCommit adds nothing",
    async (_case, options) => {
      const enqueueJob = spyEnqueue();
      const bus = busWith(
        DELETED,
        [
          plain("probe.a"),
          queued("probe.b", { jobKey: () => "deleted-up-1" }),
          plain("probe.c"),
        ],
        enqueueJob,
      );

      const { afterCommit } = await bus.emit(
        ORIGIN,
        DELETED,
        { uploadId: "up-1" },
        options,
      );

      expect(timeline).toEqual(["probe.a", "enqueue", "probe.c"]);
      expect(enqueueJob.mock.calls[0]?.[3]?.tx).toBeUndefined();
      await afterCommit();
      expect(timeline).toEqual(["probe.a", "enqueue", "probe.c"]);
    },
  );

  it("a failing enqueue is only logged and the plain subscribers still run", async () => {
    const failure = new JobPayloadError("payload does not match probe.record");
    const bus = busWith(
      DELETED,
      [queued("probe.a"), plain("probe.b")],
      async () => {
        throw failure;
      },
    );

    const { afterCommit } = await bus.emit(ORIGIN, DELETED, {
      uploadId: "up-1",
    });

    expect(afterCommit).toBeTypeOf("function");
    expect(timeline).toEqual(["probe.b"]);
    expect(mockLogger.error.mock.calls).toStrictEqual([
      [
        "Event subscriber failed",
        {
          event: "uploads.deleted",
          subscriber: "probe.a",
          module: "probe",
          organizationId: "org-1",
          error: failure,
        },
      ],
    ]);
  });
});

describe("emit with tx: dev console", () => {
  it("records every subscriber once with its outcome after afterCommit", async () => {
    const entries: { subscribers: { id: string; outcome: string }[] }[] = [];
    installDevtoolsSink(
      {
        record: (kind, data) => {
          if (kind === "event") {
            entries.push(data as unknown as (typeof entries)[number]);
          }
        },
      },
      vi.fn(),
    );
    const bus = busWith(
      DELETED,
      [plain("probe.a"), queued("probe.b")],
      spyEnqueue(),
    );

    const { afterCommit } = await bus.emit(
      ORIGIN,
      DELETED,
      { uploadId: "up-1" },
      { tx: TX },
    );
    await afterCommit();

    const outcomes = entries
      .flatMap((entry) => entry.subscribers)
      .map(({ id, outcome }) => `${id} ${outcome}`)
      .sort();
    expect(outcomes).toEqual(["probe.a ok", "probe.b queued"]);
  });

  it("records one entry with the error of the queued subscriber when its enqueue fails", async () => {
    const entries: unknown[] = [];
    installDevtoolsSink(
      {
        record: (kind, data) => {
          if (kind === "event") {
            entries.push(data);
          }
        },
      },
      vi.fn(),
    );
    const failure = new JobPayloadError("payload does not match probe.record");
    const bus = busWith(
      DELETED,
      [plain("probe.a"), queued("probe.b")],
      async () => {
        throw failure;
      },
    );

    await expect(
      bus.emit(ORIGIN, DELETED, { uploadId: "up-1" }, { tx: TX }),
    ).rejects.toBe(failure);

    expect(entries).toEqual([
      expect.objectContaining({
        name: "uploads.deleted",
        organizationId: "org-1",
        rejected: null,
        subscribers: [
          {
            id: "probe.b",
            module: "probe",
            durationMs: expect.any(Number),
            outcome: "error",
            error: expect.objectContaining({
              name: "JobPayloadError",
              message: "payload does not match probe.record",
            }),
          },
        ],
      }),
    ]);
  });
});
