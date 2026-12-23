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
import type { EnqueueJob } from "@/shared/lib/jobs/enqueue";
import { coreEvents } from "../core-events";
import type { AnyDomainEvent, EventOrigin } from "../define-events";
import {
  createEventBus,
  type EventBus,
  type EventBusInput,
} from "../event-bus";

const TIMEZONE = "organizations.timezone-changed";
const PROFILE = "account.profile-updated";
const KEY_CREATED = "api-keys.created";

const FIRST_ID = "0190a000-0000-7000-8000-000000000001";
const SECOND_ID = "0190a000-0000-7000-8000-000000000002";
const UUID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const ORG_ORIGIN: EventOrigin = {
  organizationId: "org-1",
  actorUserId: "u-1",
};
const USER_ORIGIN: EventOrigin = {
  organizationId: null,
  actorUserId: "u-1",
  impersonatedBy: "a-1",
};
const TIMEZONE_PAYLOAD = { previous: null, timezone: "Europe/Warsaw" };
const PROFILE_PAYLOAD = { userId: "u-1", fields: ["name"] };

function busWith(
  event: string,
  subscribers: unknown,
  extra: Partial<EventBusInput> = {},
): EventBus {
  return createEventBus({
    core: coreEvents,
    events: [
      {
        module: "api-keys",
        value: { "api-keys.created": z.object({ apiKeyId: z.string() }) },
      },
    ],
    subscribers: [
      { module: "probe", value: { [event]: subscribers } },
    ] as unknown as EventBusInput["subscribers"],
    ...extra,
  });
}

function sequence(...values: string[]): () => string {
  return () => {
    const value = values.shift();
    if (value === undefined) {
      throw new Error("sequence exhausted");
    }
    return value;
  };
}

function plain(received: AnyDomainEvent[], id = "probe.plain") {
  return {
    id,
    run: (event: AnyDomainEvent) => {
      received.push(event);
    },
  };
}

function queued(extra: Record<string, unknown> = {}) {
  return {
    id: "probe.queued",
    queued: {
      job: "probe.record",
      payload: () => ({ subject: "s-1" }),
      ...extra,
    },
  };
}

function spyEnqueue() {
  return vi.fn<EnqueueJob>(async () => ({
    outboxId: "outbox-1",
    duplicate: false,
  }));
}

function jobKeys(enqueueJob: ReturnType<typeof spyEnqueue>) {
  return enqueueJob.mock.calls.map(([, , , options]) => options?.jobKey);
}

const entries: Record<string, unknown>[] = [];

function captureDevtools(): void {
  installDevtoolsSink(
    {
      record: (kind, data) => {
        if (kind === "event") {
          entries.push(data as Record<string, unknown>);
        }
      },
    },
    vi.fn(),
  );
}

beforeEach(() => {
  entries.length = 0;
  mockLogger.error.mockReset();
  removeDevtoolsSink();
});

afterEach(() => {
  vi.useRealTimers();
  removeDevtoolsSink();
});

describe("event identity: the envelope", () => {
  it("an organization event carries the id and the time of its emit and is frozen", async () => {
    const received: AnyDomainEvent[] = [];
    const bus = busWith(TIMEZONE, plain(received), {
      newId: () => "0190a000-0000-7000-8000-000000000001",
      now: () => new Date("2026-12-19T10:00:00.000Z"),
    });

    await bus.emit(ORG_ORIGIN, TIMEZONE, TIMEZONE_PAYLOAD);

    expect(received).toStrictEqual([
      {
        id: "0190a000-0000-7000-8000-000000000001",
        occurredAt: "2026-12-19T10:00:00.000Z",
        name: "organizations.timezone-changed",
        scope: "organization",
        organizationId: "org-1",
        actorUserId: "u-1",
        serviceMode: false,
        impersonatedBy: null,
        payload: { previous: null, timezone: "Europe/Warsaw" },
      },
    ]);
    expect(Object.isFrozen(received[0])).toBe(true);
  });

  it("a user event carries the id and the time of its emit and is frozen", async () => {
    const received: AnyDomainEvent[] = [];
    const bus = busWith(PROFILE, plain(received), {
      newId: () => "0190a000-0000-7000-8000-000000000001",
      now: () => new Date("2026-12-19T10:00:00.123Z"),
    });

    await bus.emit(USER_ORIGIN, PROFILE, PROFILE_PAYLOAD);

    expect(received).toStrictEqual([
      {
        id: "0190a000-0000-7000-8000-000000000001",
        occurredAt: "2026-12-19T10:00:00.123Z",
        name: "account.profile-updated",
        scope: "user",
        organizationId: null,
        actorUserId: "u-1",
        serviceMode: false,
        impersonatedBy: "a-1",
        payload: { userId: "u-1", fields: ["name"] },
      },
    ]);
    expect(Object.isFrozen(received[0])).toBe(true);
  });

  it("without an injected clock occurredAt is the current time", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime("2026-12-19T10:00:00.456Z");
    const received: AnyDomainEvent[] = [];

    await busWith(TIMEZONE, plain(received)).emit(
      ORG_ORIGIN,
      TIMEZONE,
      TIMEZONE_PAYLOAD,
    );

    expect(received).toHaveLength(1);
    expect(received[0]).toHaveProperty(
      "occurredAt",
      "2026-12-19T10:00:00.456Z",
    );
  });

  it("an id and occurredAt smuggled into the origin and the payload never replace the ones of the bus", async () => {
    const received: AnyDomainEvent[] = [];
    const bus = busWith(TIMEZONE, plain(received), {
      newId: () => FIRST_ID,
      now: () => new Date("2026-12-19T10:00:00.000Z"),
    });
    const forged = { id: "forged", occurredAt: "1970-01-01T00:00:00.000Z" };

    await bus.emit({ ...ORG_ORIGIN, ...forged } as EventOrigin, TIMEZONE, {
      ...TIMEZONE_PAYLOAD,
      ...forged,
    });

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      id: "0190a000-0000-7000-8000-000000000001",
      occurredAt: "2026-12-19T10:00:00.000Z",
    });
  });

  it.each([
    ["id", (event: AnyDomainEvent) => Object.assign(event, { id: "x" })],
    [
      "occurredAt",
      (event: AnyDomainEvent) => Object.assign(event, { occurredAt: "x" }),
    ],
  ])(
    "a subscriber assigning %s gets a TypeError and the next one sees the original values",
    async (_field, tamper) => {
      const received: AnyDomainEvent[] = [];
      const bus = busWith(
        TIMEZONE,
        [{ id: "probe.a", run: tamper }, plain(received, "probe.b")],
        {
          newId: () => FIRST_ID,
          now: () => new Date("2026-12-19T10:00:00.000Z"),
        },
      );

      await bus.emit(ORG_ORIGIN, TIMEZONE, TIMEZONE_PAYLOAD);

      expect(mockLogger.error).toHaveBeenCalledTimes(1);
      expect(mockLogger.error.mock.calls[0]?.[1]).toMatchObject({
        subscriber: "probe.a",
        error: expect.any(TypeError),
      });
      expect(received).toHaveLength(1);
      expect(received[0]).toMatchObject({
        id: "0190a000-0000-7000-8000-000000000001",
        occurredAt: "2026-12-19T10:00:00.000Z",
      });
    },
  );
});

describe("event identity: one id per emit", () => {
  it.each([
    ["organization", ORG_ORIGIN, TIMEZONE, TIMEZONE_PAYLOAD],
    ["user", USER_ORIGIN, PROFILE, PROFILE_PAYLOAD],
  ])(
    "two identical emits with the %s scope get two different UUIDv7 ids by default",
    async (_scope, origin, name, payload) => {
      const received: AnyDomainEvent[] = [];
      const bus = busWith(name, plain(received));

      await bus.emit(origin, name, payload);
      await bus.emit(origin, name, payload);

      expect(received).toHaveLength(2);
      const [first, second] = received.map((event) => event.id);
      expect(first).toMatch(UUID_V7);
      expect(second).toMatch(UUID_V7);
      expect(first).not.toBe(second);
    },
  );

  it("every subscriber of one emit sees the same id and the next emit takes the next one", async () => {
    const received: AnyDomainEvent[] = [];
    const bus = busWith(
      TIMEZONE,
      [plain(received, "probe.a"), plain(received, "probe.b")],
      { newId: sequence(FIRST_ID, SECOND_ID) },
    );

    await bus.emit(ORG_ORIGIN, TIMEZONE, TIMEZONE_PAYLOAD);
    await bus.emit(ORG_ORIGIN, TIMEZONE, TIMEZONE_PAYLOAD);

    expect(received.map((event) => event.id)).toEqual([
      "0190a000-0000-7000-8000-000000000001",
      "0190a000-0000-7000-8000-000000000001",
      "0190a000-0000-7000-8000-000000000002",
      "0190a000-0000-7000-8000-000000000002",
    ]);
  });
});

describe("event identity: job keys of queued subscribers", () => {
  it("the default key of an organization event hashes the id of the envelope, not its time", async () => {
    const enqueueJob = spyEnqueue();
    const times = sequence(
      "2026-12-19T10:00:00.000Z",
      "2026-12-19T11:00:00.000Z",
    );
    const bus = busWith(TIMEZONE, queued(), {
      enqueueJob,
      newId: sequence(FIRST_ID, SECOND_ID),
      now: () => new Date(times()),
    });

    await bus.emit(ORG_ORIGIN, TIMEZONE, TIMEZONE_PAYLOAD);
    await bus.emit(ORG_ORIGIN, TIMEZONE, TIMEZONE_PAYLOAD);

    expect(jobKeys(enqueueJob)).toEqual([
      "7df444a3f8ac34edd803f9d02c5e4b7f0125bb3bae512914bb94cdf76c2554a4",
      "c93c43ada342042c58bb80df81f66e64bf2573e3a336dd2395dc7e433b33d241",
    ]);
  });

  it("the default key of an organization event stays the same when only the payload differs", async () => {
    const enqueueJob = spyEnqueue();
    const bus = busWith(TIMEZONE, queued(), {
      enqueueJob,
      newId: () => FIRST_ID,
    });

    await bus.emit(ORG_ORIGIN, TIMEZONE, TIMEZONE_PAYLOAD);
    await bus.emit(ORG_ORIGIN, TIMEZONE, {
      previous: "Europe/Warsaw",
      timezone: "Asia/Tokyo",
    });

    expect(jobKeys(enqueueJob)).toEqual([
      "7df444a3f8ac34edd803f9d02c5e4b7f0125bb3bae512914bb94cdf76c2554a4",
      "7df444a3f8ac34edd803f9d02c5e4b7f0125bb3bae512914bb94cdf76c2554a4",
    ]);
  });

  it("a jobKey built from event.id gives every emit its own key", async () => {
    const enqueueJob = spyEnqueue();
    const bus = busWith(
      TIMEZONE,
      queued({ jobKey: (event: AnyDomainEvent) => event.id }),
      { enqueueJob, newId: sequence(FIRST_ID, SECOND_ID) },
    );

    await bus.emit(ORG_ORIGIN, TIMEZONE, TIMEZONE_PAYLOAD);
    await bus.emit(ORG_ORIGIN, TIMEZONE, TIMEZONE_PAYLOAD);

    expect(jobKeys(enqueueJob)).toEqual([
      "0190a000-0000-7000-8000-000000000001",
      "0190a000-0000-7000-8000-000000000002",
    ]);
  });

  it("the default key of a user event hashes the id of the envelope", async () => {
    const enqueueJob = spyEnqueue();
    const bus = busWith(PROFILE, queued(), {
      enqueueJob,
      newId: sequence(FIRST_ID, SECOND_ID),
    });

    await bus.emit(USER_ORIGIN, PROFILE, PROFILE_PAYLOAD);
    await bus.emit(USER_ORIGIN, PROFILE, PROFILE_PAYLOAD);

    expect(jobKeys(enqueueJob)).toEqual([
      "5781c06eb5cb95a0fceb35f0123f1f547b9e01f1553a0c86dd1f0f01f7e5962a",
      "dbf2f061f38f1075602a57c87b90fb1b8b30db795b4b4c5192a01338f047b7b5",
    ]);
  });
});

describe("event identity: dev console entries", () => {
  it.each([
    ["invalid-payload", ORG_ORIGIN, TIMEZONE, { timezone: 5 }],
    ["unknown-event", ORG_ORIGIN, "nope", { id: "forged" }],
    ["scope-mismatch", USER_ORIGIN, TIMEZONE, TIMEZONE_PAYLOAD],
  ])(
    "an emit rejected with %s is recorded with id null",
    async (rejected, origin, name, payload) => {
      captureDevtools();
      const bus = busWith(TIMEZONE, plain([]), { newId: () => FIRST_ID });

      await expect(bus.emit(origin, name, payload)).rejects.toThrow();

      expect(entries).toHaveLength(1);
      expect(entries[0]).toHaveProperty("rejected", rejected);
      expect(entries[0]).toHaveProperty("id", null);
    },
  );

  it("a delivered emit is recorded with the id its subscriber received", async () => {
    captureDevtools();
    const received: AnyDomainEvent[] = [];
    const bus = busWith(TIMEZONE, plain(received), {
      newId: sequence(FIRST_ID, SECOND_ID),
    });

    await bus.emit(ORG_ORIGIN, TIMEZONE, TIMEZONE_PAYLOAD);

    expect(received.map((event) => event.id)).toEqual([
      "0190a000-0000-7000-8000-000000000001",
    ]);
    expect(entries.map((entry) => entry.id)).toEqual([
      "0190a000-0000-7000-8000-000000000001",
    ]);
  });

  it("an emit over the depth limit is recorded with the id of its own envelope", async () => {
    captureDevtools();
    const received: AnyDomainEvent[] = [];
    const bus: EventBus = busWith(
      TIMEZONE,
      {
        id: "probe.again",
        run: async (event: AnyDomainEvent) => {
          received.push(event);
          await bus.emit(ORG_ORIGIN, TIMEZONE, TIMEZONE_PAYLOAD);
        },
      },
      {
        newId: sequence(
          "id-1",
          "id-2",
          "id-3",
          "id-4",
          "id-5",
          "id-6",
          "id-7",
          "id-8",
          "id-9",
        ),
      },
    );

    await bus.emit(ORG_ORIGIN, TIMEZONE, TIMEZONE_PAYLOAD);

    expect(received.map((event) => event.id)).toEqual([
      "id-1",
      "id-2",
      "id-3",
      "id-4",
      "id-5",
      "id-6",
      "id-7",
      "id-8",
    ]);
    expect(entries[0]).toMatchObject({
      id: "id-9",
      rejected: "depth-exceeded",
    });
    expect(entries.map((entry) => entry.id)).toEqual([
      "id-9",
      "id-8",
      "id-7",
      "id-6",
      "id-5",
      "id-4",
      "id-3",
      "id-2",
      "id-1",
    ]);
  });
});

describe("event identity: emit in a transaction", () => {
  it.each([
    ["organization", ORG_ORIGIN, KEY_CREATED, { apiKeyId: "k-1" }],
    ["user", USER_ORIGIN, PROFILE, PROFILE_PAYLOAD],
  ])(
    "the queued and the plain subscriber with the %s scope see one id and one occurredAt across the commit",
    async (_scope, origin, name, payload) => {
      captureDevtools();
      const seenByQueued: AnyDomainEvent[] = [];
      const received: AnyDomainEvent[] = [];
      const times = sequence(
        "2026-12-19T10:00:00.000Z",
        "2026-12-19T11:00:00.000Z",
      );
      const bus = busWith(
        name,
        [
          queued({
            payload: (event: AnyDomainEvent) => {
              seenByQueued.push(event);
              return { subject: "s-1" };
            },
          }),
          plain(received),
        ],
        {
          enqueueJob: spyEnqueue(),
          newId: sequence(FIRST_ID, SECOND_ID),
          now: () => new Date(times()),
        },
      );

      const { afterCommit } = await bus.emit(origin, name, payload, {
        tx: "tx-1",
      });
      expect(received).toEqual([]);
      await afterCommit();

      expect(
        [...seenByQueued, ...received].map(({ id, occurredAt }) => ({
          id,
          occurredAt,
        })),
      ).toEqual([
        {
          id: "0190a000-0000-7000-8000-000000000001",
          occurredAt: "2026-12-19T10:00:00.000Z",
        },
        {
          id: "0190a000-0000-7000-8000-000000000001",
          occurredAt: "2026-12-19T10:00:00.000Z",
        },
      ]);
      expect(entries.length).toBeGreaterThan(0);
      expect(new Set(entries.map((entry) => entry.id))).toEqual(
        new Set(["0190a000-0000-7000-8000-000000000001"]),
      );
    },
  );

  it("a failed enqueue is recorded with the id of the envelope", async () => {
    captureDevtools();
    const failure = new Error("outbox down");
    const bus = busWith(KEY_CREATED, queued(), {
      enqueueJob: async () => {
        throw failure;
      },
      newId: sequence(FIRST_ID, SECOND_ID),
    });

    await expect(
      bus.emit(ORG_ORIGIN, KEY_CREATED, { apiKeyId: "k-1" }, { tx: "tx-1" }),
    ).rejects.toBe(failure);

    expect(entries.map((entry) => entry.id)).toEqual([
      "0190a000-0000-7000-8000-000000000001",
    ]);
  });
});
