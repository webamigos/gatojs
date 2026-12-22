// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));

import type { EnqueueJob } from "@/shared/lib/jobs/enqueue";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { coreEvents } from "../core-events";
import { EventError } from "../define-events";
import { createEventBus, type EventBus } from "../event-bus";
import { EMITTED_EVENT_ID } from "@/test/event-envelope";

const ORIGIN = { organizationId: "org-a", actorUserId: "u1" };

const ACME_EVENTS = [
  {
    module: "acme",
    value: {
      "acme.renamed": z.object({ id: z.string() }),
      "acme.loop": z.object({}),
    },
  },
];

interface Recorded {
  kind: string;
  data: unknown;
}

const recorded: Recorded[] = [];
const onSinkError = vi.fn<(kind: string) => void>();

function installCapturingSink(): void {
  installDevtoolsSink(
    {
      record: (kind, data) => {
        recorded.push({ kind, data });
      },
    },
    onSinkError,
  );
}

function eventEntries(): { kind: string; data: Record<string, unknown> }[] {
  return recorded.filter((entry) => entry.kind === "event") as {
    kind: string;
    data: Record<string, unknown>;
  }[];
}

function busWith(
  subscribers: { module: string; value: Record<string, unknown> }[],
  enqueueJob?: EnqueueJob,
): EventBus {
  return createEventBus({
    core: coreEvents,
    events: ACME_EVENTS as unknown as Parameters<
      typeof createEventBus
    >[0]["events"],
    subscribers: subscribers as unknown as Parameters<
      typeof createEventBus
    >[0]["subscribers"],
    enqueueJob,
  });
}

beforeEach(() => {
  removeDevtoolsSink();
  recorded.length = 0;
  onSinkError.mockReset();
  mockLogger.error.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  removeDevtoolsSink();
});

describe("event bus probe: delivery", () => {
  it("records one event entry after the subscribers ran, with the stripped parsed payload", async () => {
    const seenWhileRunning: number[] = [];
    const bus = busWith([
      {
        module: "acme",
        value: {
          "acme.renamed": {
            id: "acme.notify",
            run: () => {
              seenWhileRunning.push(recorded.length);
            },
          },
        },
      },
    ]);
    installCapturingSink();

    await bus.emit(ORIGIN, "acme.renamed", { id: "1", extra: "dropped" });

    expect(seenWhileRunning).toEqual([0]);
    expect(eventEntries()).toEqual([
      {
        kind: "event",
        data: {
          id: EMITTED_EVENT_ID,
          name: "acme.renamed",
          organizationId: "org-a",
          actorUserId: "u1",
          serviceMode: false,
          impersonatedBy: null,
          payload: { id: "1" },
          depth: 0,
          rejected: null,
          subscribers: [
            {
              id: "acme.notify",
              module: "acme",
              durationMs: expect.any(Number),
              outcome: "ok",
            },
          ],
        },
      },
    ]);
  });

  it("records the service mode of the origin", async () => {
    const bus = busWith([]);
    installCapturingSink();

    await bus.emit(
      { organizationId: "org-b", actorUserId: null, serviceMode: true },
      "acme.renamed",
      { id: "9" },
    );

    expect(eventEntries()[0].data).toMatchObject({
      organizationId: "org-b",
      actorUserId: null,
      serviceMode: true,
      impersonatedBy: null,
      payload: { id: "9" },
      subscribers: [],
    });
  });

  it("a failing subscriber is recorded as an error, the next one still runs and the emit resolves", async () => {
    const ran: string[] = [];
    const bus = busWith([
      {
        module: "acme",
        value: {
          "acme.renamed": [
            {
              id: "acme.notify",
              run: () => {
                throw new Error("boom");
              },
            },
            {
              id: "acme.zeta",
              run: () => {
                ran.push("acme.zeta");
              },
            },
          ],
        },
      },
    ]);
    installCapturingSink();

    await expect(
      bus.emit(ORIGIN, "acme.renamed", { id: "1" }),
    ).resolves.toEqual({ afterCommit: expect.any(Function) });

    expect(ran).toEqual(["acme.zeta"]);
    expect(eventEntries()).toHaveLength(1);
    expect(eventEntries()[0].data.subscribers).toEqual([
      {
        id: "acme.notify",
        module: "acme",
        durationMs: expect.any(Number),
        outcome: "error",
        error: { name: "Error", message: "boom" },
      },
      {
        id: "acme.zeta",
        module: "acme",
        durationMs: expect.any(Number),
        outcome: "ok",
      },
    ]);
  });

  it("a queued subscriber is recorded as queued with its job", async () => {
    const enqueueJob = vi.fn<EnqueueJob>(async () => ({
      outboxId: "outbox-1",
      duplicate: false,
    }));
    const bus = busWith(
      [
        {
          module: "invoices",
          value: {
            "acme.renamed": {
              id: "invoices.sync",
              queued: {
                job: "invoices.sync-job",
                payload: (event: { payload: { id: string } }) => ({
                  id: event.payload.id,
                }),
              },
            },
          },
        },
      ],
      enqueueJob,
    );
    installCapturingSink();

    await bus.emit(ORIGIN, "acme.renamed", { id: "1" });

    expect(enqueueJob).toHaveBeenCalledTimes(1);
    expect(eventEntries()[0].data.subscribers).toEqual([
      {
        id: "invoices.sync",
        module: "invoices",
        durationMs: expect.any(Number),
        outcome: "queued",
        job: "invoices.sync-job",
      },
    ]);
  });

  it("a queued subscriber without an enqueuer is recorded as an error", async () => {
    const bus = busWith([
      {
        module: "invoices",
        value: {
          "acme.renamed": {
            id: "invoices.sync",
            queued: {
              job: "invoices.sync-job",
              payload: () => ({}),
            },
          },
        },
      },
    ]);
    installCapturingSink();

    await expect(
      bus.emit(ORIGIN, "acme.renamed", { id: "1" }),
    ).resolves.toEqual({ afterCommit: expect.any(Function) });

    expect(eventEntries()[0].data.subscribers).toEqual([
      {
        id: "invoices.sync",
        module: "invoices",
        durationMs: expect.any(Number),
        outcome: "error",
        error: {
          name: "EventError",
          message: "no job enqueuer for queued subscriber invoices.sync",
        },
      },
    ]);
  });

  it("records no entry and still delivers without a sink", async () => {
    const ran: string[] = [];
    const bus = busWith([
      {
        module: "acme",
        value: {
          "acme.renamed": {
            id: "acme.notify",
            run: () => {
              ran.push("acme.notify");
            },
          },
        },
      },
    ]);

    await bus.emit(ORIGIN, "acme.renamed", { id: "1" });
    installCapturingSink();

    expect(ran).toEqual(["acme.notify"]);
    expect(recorded).toEqual([]);
  });
});

describe("event bus probe: durations", () => {
  it("a subscriber that takes 30 ms is recorded with a 30 ms duration", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const bus = busWith([
      {
        module: "acme",
        value: {
          "acme.renamed": {
            id: "acme.notify",
            run: () => {
              vi.advanceTimersByTime(30);
            },
          },
        },
      },
    ]);
    installCapturingSink();

    await bus.emit(ORIGIN, "acme.renamed", { id: "1" });

    expect(eventEntries()[0].data.subscribers).toEqual([
      { id: "acme.notify", module: "acme", durationMs: 30, outcome: "ok" },
    ]);
  });

  it("a failing subscriber that took 15 ms is recorded with a 15 ms duration", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const bus = busWith([
      {
        module: "acme",
        value: {
          "acme.renamed": {
            id: "acme.notify",
            run: () => {
              vi.advanceTimersByTime(15);
              throw new Error("boom");
            },
          },
        },
      },
    ]);
    installCapturingSink();

    await bus.emit(ORIGIN, "acme.renamed", { id: "1" });

    expect(eventEntries()[0].data.subscribers).toEqual([
      {
        id: "acme.notify",
        module: "acme",
        durationMs: 15,
        outcome: "error",
        error: { name: "Error", message: "boom" },
      },
    ]);
  });
});

describe("event bus probe: durations from a non-zero clock", () => {
  it("ok and error subscribers are measured from their own start, not added to it", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    vi.advanceTimersByTime(1000);
    const bus = busWith([
      {
        module: "acme",
        value: {
          "acme.renamed": [
            {
              id: "acme.first",
              run: () => {
                vi.advanceTimersByTime(30);
              },
            },
            {
              id: "acme.second",
              run: () => {
                vi.advanceTimersByTime(15);
                throw new Error("boom");
              },
            },
          ],
        },
      },
    ]);
    installCapturingSink();

    await bus.emit(ORIGIN, "acme.renamed", { id: "1" });

    expect(eventEntries()[0].data.subscribers).toEqual([
      { id: "acme.first", module: "acme", durationMs: 30, outcome: "ok" },
      {
        id: "acme.second",
        module: "acme",
        durationMs: 15,
        outcome: "error",
        error: { name: "Error", message: "boom" },
      },
    ]);
  });

  it("a subscriber that throws a string is recorded as an Error with that message", async () => {
    const bus = busWith([
      {
        module: "acme",
        value: {
          "acme.renamed": {
            id: "acme.notify",
            run: () => {
              throw "boom";
            },
          },
        },
      },
    ]);
    installCapturingSink();

    await expect(
      bus.emit(ORIGIN, "acme.renamed", { id: "1" }),
    ).resolves.toEqual({ afterCommit: expect.any(Function) });

    expect(eventEntries()[0].data.subscribers).toEqual([
      {
        id: "acme.notify",
        module: "acme",
        durationMs: expect.any(Number),
        outcome: "error",
        error: { name: "Error", message: "boom" },
      },
    ]);
  });
});

describe("event bus probe: rejected emits", () => {
  it("an unknown event is recorded as rejected and still throws", async () => {
    const bus = busWith([]);
    installCapturingSink();

    const failure = await bus
      .emit(ORIGIN, "nope", { id: "1" })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(EventError);
    expect((failure as Error).message).toBe("unknown event: nope");
    expect(eventEntries()).toHaveLength(1);
    expect(eventEntries()[0].data).toMatchObject({
      id: null,
      name: "nope",
      organizationId: "org-a",
      actorUserId: "u1",
      rejected: "unknown-event",
      subscribers: [],
    });
  });

  it("an invalid payload is recorded as rejected, never reaches a subscriber and still throws", async () => {
    const run = vi.fn();
    const bus = busWith([
      {
        module: "acme",
        value: { "acme.renamed": { id: "acme.notify", run } },
      },
    ]);
    installCapturingSink();

    const failure = await bus
      .emit(ORIGIN, "acme.renamed", { id: 5 })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(EventError);
    expect((failure as Error).message).toBe("invalid payload for acme.renamed");
    expect(run).not.toHaveBeenCalled();
    expect(eventEntries()).toHaveLength(1);
    expect(eventEntries()[0].data).toMatchObject({
      id: null,
      name: "acme.renamed",
      rejected: "invalid-payload",
      subscribers: [],
    });
  });

  it("nesting 9 deep records the ninth emit as depth-exceeded and the others with their depth", async () => {
    let runs = 0;
    const bus: EventBus = busWith([
      {
        module: "acme",
        value: {
          "acme.loop": {
            id: "acme.again",
            run: async () => {
              runs += 1;
              if (runs < 20) {
                await bus.emit(ORIGIN, "acme.loop", {});
              }
            },
          },
        },
      },
    ]);
    installCapturingSink();

    await expect(bus.emit(ORIGIN, "acme.loop", {})).resolves.toEqual({
      afterCommit: expect.any(Function),
    });

    expect(runs).toBe(8);
    const entries = eventEntries();
    expect(entries.map((entry) => entry.data.depth)).toEqual([
      8, 7, 6, 5, 4, 3, 2, 1, 0,
    ]);
    expect(entries.map((entry) => entry.data.rejected)).toEqual([
      "depth-exceeded",
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(entries[0].data.subscribers).toEqual([]);
  });
});

describe("event bus probe: a failing sink", () => {
  it("never changes delivery or the emit result and reports the failure once", async () => {
    const ran: string[] = [];
    const bus = busWith([
      {
        module: "acme",
        value: {
          "acme.renamed": {
            id: "acme.notify",
            run: () => {
              ran.push("acme.notify");
            },
          },
        },
      },
    ]);
    installDevtoolsSink(
      {
        record: () => {
          throw new Error("sink down");
        },
      },
      onSinkError,
    );

    await expect(
      bus.emit(ORIGIN, "acme.renamed", { id: "1" }),
    ).resolves.toEqual({ afterCommit: expect.any(Function) });
    await bus.emit(ORIGIN, "acme.renamed", { id: "2" });

    expect(ran).toEqual(["acme.notify", "acme.notify"]);
    expect(onSinkError).toHaveBeenCalledTimes(1);
    expect(onSinkError).toHaveBeenCalledWith("event");
  });

  it("a rejected emit still throws the EventError when the sink throws", async () => {
    const bus = busWith([]);
    installDevtoolsSink(
      {
        record: () => {
          throw new Error("sink down");
        },
      },
      onSinkError,
    );

    await expect(bus.emit(ORIGIN, "nope", {})).rejects.toThrow(
      "unknown event: nope",
    );
  });
});

describe("event bus probe: review findings", () => {
  it("a rejected unknown-event payload is recorded as a copy", async () => {
    const bus = busWith([]);
    installCapturingSink();
    const payload = { id: "1", nested: { label: "a" } };

    await bus.emit(ORIGIN, "nope", payload).catch(() => undefined);
    payload.id = "changed";
    payload.nested.label = "changed";

    expect(eventEntries()[0].data.payload).toEqual({
      id: "1",
      nested: { label: "a" },
    });
  });

  it("a rejected invalid payload is recorded as a copy", async () => {
    const bus = busWith([]);
    installCapturingSink();
    const payload = { id: 5, nested: { label: "a" } };

    await bus.emit(ORIGIN, "acme.renamed", payload).catch(() => undefined);
    payload.id = 6;
    payload.nested.label = "changed";

    expect(eventEntries()[0].data.payload).toEqual({
      id: 5,
      nested: { label: "a" },
    });
  });

  it("a subscriber throwing an object without a prototype does not stop delivery, with a sink", async () => {
    const ran: string[] = [];
    const bus = busWith([
      {
        module: "acme",
        value: {
          "acme.renamed": [
            {
              id: "acme.a-first",
              run: () => {
                throw Object.create(null);
              },
            },
            {
              id: "acme.b-second",
              run: () => {
                ran.push("acme.b-second");
              },
            },
          ],
        },
      },
    ]);
    installCapturingSink();

    await expect(
      bus.emit(ORIGIN, "acme.renamed", { id: "1" }),
    ).resolves.toEqual({ afterCommit: expect.any(Function) });

    expect(ran).toEqual(["acme.b-second"]);
    expect(eventEntries()).toHaveLength(1);
    expect(eventEntries()[0].data.subscribers).toEqual([
      {
        id: "acme.a-first",
        module: "acme",
        durationMs: expect.any(Number),
        outcome: "error",
        error: { name: "Error", message: expect.any(String) },
      },
      {
        id: "acme.b-second",
        module: "acme",
        durationMs: expect.any(Number),
        outcome: "ok",
      },
    ]);
  });

  it("a subscriber throwing an object without a prototype does not stop delivery, without a sink", async () => {
    const ran: string[] = [];
    const bus = busWith([
      {
        module: "acme",
        value: {
          "acme.renamed": [
            {
              id: "acme.a-first",
              run: () => {
                throw Object.create(null);
              },
            },
            {
              id: "acme.b-second",
              run: () => {
                ran.push("acme.b-second");
              },
            },
          ],
        },
      },
    ]);

    await expect(
      bus.emit(ORIGIN, "acme.renamed", { id: "1" }),
    ).resolves.toEqual({ afterCommit: expect.any(Function) });

    expect(ran).toEqual(["acme.b-second"]);
  });

  it("records the identity frozen into the event, not an origin mutated during delivery", async () => {
    const origin = { organizationId: "org-a", actorUserId: "u1" } as {
      organizationId: string;
      actorUserId: string | null;
      serviceMode?: boolean;
    };
    const bus = busWith([
      {
        module: "acme",
        value: {
          "acme.renamed": {
            id: "acme.notify",
            run: () => {
              origin.organizationId = "org-evil";
              origin.actorUserId = "intruder";
              origin.serviceMode = true;
            },
          },
        },
      },
    ]);
    installCapturingSink();

    await bus.emit(origin, "acme.renamed", { id: "1" });

    expect(eventEntries()[0].data).toMatchObject({
      organizationId: "org-a",
      actorUserId: "u1",
      serviceMode: false,
    });
  });

  it("reads no clock while delivering when no sink is installed", async () => {
    const clock = vi.spyOn(performance, "now");
    const bus = busWith([
      {
        module: "acme",
        value: {
          "acme.renamed": [
            { id: "acme.a", run: () => undefined },
            {
              id: "acme.b",
              run: () => {
                throw new Error("boom");
              },
            },
          ],
        },
      },
    ]);

    await bus.emit(ORIGIN, "acme.renamed", { id: "1" });

    expect(clock).not.toHaveBeenCalled();
    clock.mockRestore();
  });
});

describe("event bus probe: safe-copy fallbacks", () => {
  it("records the uncopyable marker as the payload of a rejected event holding a function", async () => {
    const bus = busWith([]);
    installCapturingSink();

    await bus
      .emit(ORIGIN, "nope", { id: "1", callback: () => undefined })
      .catch(() => undefined);

    expect(eventEntries()[0].data).toMatchObject({
      rejected: "unknown-event",
      payload: "[uncopyable]",
    });
  });

  it("records the unreadable marker when a subscriber throws an object without a prototype", async () => {
    const bus = busWith([
      {
        module: "acme",
        value: {
          "acme.renamed": {
            id: "acme.notify",
            run: () => {
              throw Object.create(null);
            },
          },
        },
      },
    ]);
    installCapturingSink();

    await bus.emit(ORIGIN, "acme.renamed", { id: "1" });

    expect(eventEntries()[0].data.subscribers).toEqual([
      {
        id: "acme.notify",
        module: "acme",
        durationMs: expect.any(Number),
        outcome: "error",
        error: { name: "Error", message: "[unreadable thrown value]" },
      },
    ]);
  });
});
