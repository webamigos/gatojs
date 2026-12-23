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
import type { JobMap } from "@/shared/lib/jobs/define-jobs";
import { createJobEnqueuer, type EnqueueJob } from "@/shared/lib/jobs/enqueue";
import { createJobRegistry } from "@/shared/lib/jobs/registry";
import { createMemoryJobRuntime } from "@/shared/lib/jobs/testing";
import type { ModuleEntry } from "@/shared/lib/modules/gato-config";
import {
  EventError,
  userEvent,
  type EventMap,
  type EventOrigin,
} from "../define-events";
import { createEventBus, type EventBus } from "../event-bus";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const PROFILE = "account.profile-updated";
const TIMEZONE = "organizations.timezone-changed";

const USER_ORIGIN: EventOrigin = {
  organizationId: null,
  actorUserId: "u-1",
  impersonatedBy: "a-1",
};
const ORG_ORIGIN: EventOrigin = {
  organizationId: "org-1",
  actorUserId: "u-1",
  serviceMode: true,
  impersonatedBy: null,
};

type Subscribers = Parameters<typeof createEventBus>[0]["subscribers"];

function coreMap(event: string): EventMap {
  return event === TIMEZONE
    ? { [TIMEZONE]: z.object({ timezone: z.string() }) }
    : {
        [PROFILE]: userEvent(
          z.object({ userId: z.string(), fields: z.array(z.string()) }),
        ),
      };
}

function busWith(
  event: string,
  subscribers: unknown,
  enqueueJob?: EnqueueJob,
  newId?: () => string,
): EventBus {
  return createEventBus({
    core: coreMap(event),
    events: [],
    subscribers: [
      { module: "audit-logs", value: { [event]: subscribers } },
    ] as unknown as Subscribers,
    enqueueJob,
    newId,
  });
}

function recorder(received: unknown[], id = "audit-logs.record") {
  return {
    id,
    run: (event: unknown) => {
      received.push(event);
    },
  };
}

function queued(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    queued: {
      job: "audit-logs.prune-dispatch",
      payload: (event: { payload: { userId: string } }) => ({
        subject: event.payload.userId,
      }),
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

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

function constructionError(core: () => EventMap): Error {
  const map = core();
  try {
    createEventBus({ core: map, events: [], subscribers: [] });
  } catch (error) {
    return error as Error;
  }
  throw new Error("createEventBus did not throw");
}

beforeEach(() => {
  entries.length = 0;
  mockLogger.error.mockReset();
  removeDevtoolsSink();
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("event bus: envelope scope", () => {
  it("a user event reaches the subscriber with scope user, no organization and the impersonator", async () => {
    const received: unknown[] = [];

    await busWith(PROFILE, recorder(received)).emit(USER_ORIGIN, PROFILE, {
      userId: "u-1",
      fields: ["name"],
    });

    expect(received).toStrictEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "account.profile-updated",
        scope: "user",
        organizationId: null,
        actorUserId: "u-1",
        serviceMode: false,
        impersonatedBy: "a-1",
        payload: { userId: "u-1", fields: ["name"] },
      },
    ]);
  });

  it("a user event and its nested payload are frozen", async () => {
    const received: { payload: { fields: string[] } }[] = [];

    await busWith(PROFILE, recorder(received)).emit(USER_ORIGIN, PROFILE, {
      userId: "u-1",
      fields: ["name"],
    });

    expect(received).toHaveLength(1);
    expect(received[0]).toHaveProperty("scope", "user");
    expect(Object.isFrozen(received[0])).toBe(true);
    expect(Object.isFrozen(received[0].payload)).toBe(true);
    expect(Object.isFrozen(received[0].payload.fields)).toBe(true);
  });

  it("a user origin without an actor and an impersonator delivers null for both", async () => {
    const received: unknown[] = [];

    await busWith(PROFILE, recorder(received)).emit(
      { organizationId: null, actorUserId: null },
      PROFILE,
      { userId: "u-1", fields: ["name"] },
    );

    expect(received).toStrictEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "account.profile-updated",
        scope: "user",
        organizationId: null,
        actorUserId: null,
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: "u-1", fields: ["name"] },
      },
    ]);
  });

  it("serviceMode true smuggled into a user origin is delivered as false", async () => {
    const received: unknown[] = [];

    await busWith(PROFILE, recorder(received)).emit(
      { ...USER_ORIGIN, serviceMode: true } as EventOrigin,
      PROFILE,
      { userId: "u-1", fields: ["name"] },
    );

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ scope: "user", serviceMode: false });
  });

  it("an organization event only gains scope organization", async () => {
    const received: unknown[] = [];

    await busWith(TIMEZONE, recorder(received)).emit(ORG_ORIGIN, TIMEZONE, {
      timezone: "Europe/Warsaw",
    });

    expect(received).toStrictEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.timezone-changed",
        scope: "organization",
        organizationId: "org-1",
        actorUserId: "u-1",
        serviceMode: true,
        impersonatedBy: null,
        payload: { timezone: "Europe/Warsaw" },
      },
    ]);
  });

  it("a user event declared by a module is delivered with scope user", async () => {
    const received: unknown[] = [];
    const bus = createEventBus({
      core: {},
      events: [
        {
          module: "crm",
          value: {
            "crm.contact-linked": userEvent(z.object({ userId: z.string() })),
          },
        },
      ],
      subscribers: [
        {
          module: "crm",
          value: { "crm.contact-linked": recorder(received, "crm.record") },
        },
      ] as unknown as Subscribers,
    });

    await bus.emit(USER_ORIGIN, "crm.contact-linked", { userId: "u-1" });

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ scope: "user", organizationId: null });
  });

  it("the dev console entry of a delivered user event has no organization", async () => {
    captureDevtools();

    await busWith(PROFILE, recorder([])).emit(USER_ORIGIN, PROFILE, {
      userId: "u-1",
      fields: ["name"],
    });

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      name: "account.profile-updated",
      organizationId: null,
      actorUserId: "u-1",
      serviceMode: false,
      impersonatedBy: "a-1",
      rejected: null,
    });
  });
});

describe("event bus: origin and event scope must match", () => {
  it("a user event with an organization origin is refused, recorded and never delivered", async () => {
    captureDevtools();
    const received: unknown[] = [];

    const error = await rejection(
      busWith(PROFILE, recorder(received)).emit(
        { organizationId: "org-1", actorUserId: "u-1" },
        PROFILE,
        { userId: "u-1", fields: ["name"] },
      ),
    );

    expect(error).toBeInstanceOf(EventError);
    expect((error as Error).message).toBe(
      "event account.profile-updated is user-scoped; emit it with userEventOrigin",
    );
    expect(received).toEqual([]);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      id: null,
      name: "account.profile-updated",
      rejected: "scope-mismatch",
      subscribers: [],
    });
  });

  it("an organization event with a user origin is refused, recorded and never delivered", async () => {
    captureDevtools();
    const received: unknown[] = [];

    const error = await rejection(
      busWith(TIMEZONE, recorder(received)).emit(
        { organizationId: null, actorUserId: "u-1" },
        TIMEZONE,
        { timezone: "Europe/Warsaw" },
      ),
    );

    expect(error).toBeInstanceOf(EventError);
    expect((error as Error).message).toBe(
      "event organizations.timezone-changed is organization-scoped; emit it with an organization origin",
    );
    expect(received).toEqual([]);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      id: null,
      name: "organizations.timezone-changed",
      rejected: "scope-mismatch",
      subscribers: [],
    });
  });

  it("a refused user event enqueues no job", async () => {
    const enqueueJob = spyEnqueue();

    const error = await rejection(
      busWith(PROFILE, queued("audit-logs.x"), enqueueJob).emit(
        { organizationId: "org-1", actorUserId: "u-1" },
        PROFILE,
        { userId: "u-1", fields: ["name"] },
      ),
    );

    expect(error).toBeInstanceOf(EventError);
    expect(enqueueJob).not.toHaveBeenCalled();
  });
});

describe("event bus: declaration of a user event", () => {
  it("a user event without userId does not construct", () => {
    const error = constructionError(() => ({
      "account.x": userEvent(z.object({ fields: z.array(z.string()) })),
    }));

    expect(error).toBeInstanceOf(EventError);
    expect(error.message).toBe(
      "event account.x is user-scoped and must declare userId",
    );
  });

  it("a user event declaring organizationId gets the existing organizationId problem", () => {
    const error = constructionError(() => ({
      "account.x": userEvent(
        z.object({ userId: z.string(), organizationId: z.string() }),
      ),
    }));

    expect(error).toBeInstanceOf(EventError);
    expect(error.message).toBe(
      "event account.x must not declare organizationId; emitEvent sets it",
    );
  });

  it("a user event with organizationId and no userId reports both problems", () => {
    const error = constructionError(() => ({
      "account.x": userEvent(z.object({ organizationId: z.string() })),
    }));

    expect(error.message.split("\n").sort()).toEqual([
      "event account.x is user-scoped and must declare userId",
      "event account.x must not declare organizationId; emitEvent sets it",
    ]);
  });

  it("the userId rule names only the user event, never an organization event beside it", () => {
    const error = constructionError(() => ({
      "account.x": userEvent(z.object({ fields: z.array(z.string()) })),
      "organizations.y": z.object({ fields: z.array(z.string()) }),
    }));

    expect(error.message).toBe(
      "event account.x is user-scoped and must declare userId",
    );
  });
});

describe("event bus: queued subscriber of a user event", () => {
  it("enqueues a system job with a null organization and no service mode", async () => {
    const enqueueJob = spyEnqueue();

    await busWith(PROFILE, queued("audit-logs.x"), enqueueJob).emit(
      { organizationId: null, actorUserId: "u-1" },
      PROFILE,
      { userId: "u-1", fields: ["name"] },
    );

    expect(enqueueJob.mock.calls).toStrictEqual([
      [
        { organizationId: null, actorUserId: "u-1", serviceMode: false },
        "audit-logs.prune-dispatch",
        { subject: "u-1" },
        { jobKey: expect.stringMatching(/^[0-9a-f]{64}$/) },
      ],
    ]);
  });

  it("the enqueuer accepts it for a system job and writes one row per emit", async () => {
    const jobs = {
      module: "audit-logs",
      value: {
        "audit-logs.prune-dispatch": {
          scope: "system",
          payload: z.object({ subject: z.string() }),
          run: () => undefined,
        },
      },
    } as unknown as ModuleEntry<JobMap>;
    const registry = createJobRegistry({ jobs: [jobs], schedules: [] });
    const runtime = createMemoryJobRuntime({ registry });
    const bus = busWith(
      PROFILE,
      queued("audit-logs.x"),
      createJobEnqueuer({
        registry: () => registry,
        runtimes: () => [runtime],
      }),
    );

    await bus.emit(USER_ORIGIN, PROFILE, { userId: "u-1", fields: ["name"] });
    await bus.emit(USER_ORIGIN, PROFILE, { userId: "u-1", fields: ["name"] });

    expect(mockLogger.error).not.toHaveBeenCalled();
    expect(
      runtime.entries.map(({ job, organizationId, envelope }) => ({
        job,
        organizationId,
        payload: envelope.payload,
      })),
    ).toEqual([
      {
        job: "audit-logs.prune-dispatch",
        organizationId: null,
        payload: { subject: "u-1" },
      },
      {
        job: "audit-logs.prune-dispatch",
        organizationId: null,
        payload: { subject: "u-1" },
      },
    ]);
  });
});

describe("event bus: default jobKey per scope", () => {
  it("two identical emits of a user event get two different keys", async () => {
    const enqueueJob = spyEnqueue();
    const bus = busWith(PROFILE, queued("audit-logs.x"), enqueueJob);

    await bus.emit(USER_ORIGIN, PROFILE, { userId: "u-1", fields: ["name"] });
    await bus.emit(USER_ORIGIN, PROFILE, { userId: "u-1", fields: ["name"] });

    const [first, second] = jobKeys(enqueueJob);
    expect(enqueueJob).toHaveBeenCalledTimes(2);
    expect(first).toEqual(expect.stringMatching(/^[0-9a-f]{64}$/));
    expect(second).toEqual(expect.stringMatching(/^[0-9a-f]{64}$/));
    expect(first).not.toBe(second);
  });

  it("two queued subscribers of one user event emit get two different keys", async () => {
    const enqueueJob = spyEnqueue();
    const bus = busWith(
      PROFILE,
      [queued("audit-logs.x"), queued("audit-logs.y")],
      enqueueJob,
    );

    await bus.emit(USER_ORIGIN, PROFILE, { userId: "u-1", fields: ["name"] });

    const [first, second] = jobKeys(enqueueJob);
    expect(enqueueJob).toHaveBeenCalledTimes(2);
    expect(first).not.toBe(second);
  });

  it("a jobKey declared by the subscriber wins on every emit of a user event", async () => {
    const enqueueJob = spyEnqueue();
    const bus = busWith(
      PROFILE,
      queued("audit-logs.x", { jobKey: () => "k-1" }),
      enqueueJob,
    );

    await bus.emit(USER_ORIGIN, PROFILE, { userId: "u-1", fields: ["name"] });
    await bus.emit(USER_ORIGIN, PROFILE, { userId: "u-1", fields: ["name"] });

    expect(jobKeys(enqueueJob)).toEqual(["k-1", "k-1"]);
  });

  it("the default key of an organization event hashes its name, the subscriber id and the event id, so identical emits stay apart", async () => {
    const enqueueJob = spyEnqueue();
    const bus = busWith(
      TIMEZONE,
      {
        id: "audit-logs.sync-timezone",
        queued: {
          job: "audit-logs.prune",
          payload: (event: { payload: { timezone: string } }) => ({
            timezone: event.payload.timezone,
          }),
        },
      },
      enqueueJob,
      vi
        .fn<() => string>()
        .mockReturnValueOnce("0190a000-0000-7000-8000-000000000001")
        .mockReturnValueOnce("0190a000-0000-7000-8000-000000000002"),
    );

    await bus.emit(ORG_ORIGIN, TIMEZONE, { timezone: "Europe/Warsaw" });
    await bus.emit(ORG_ORIGIN, TIMEZONE, { timezone: "Europe/Warsaw" });

    expect(jobKeys(enqueueJob)).toEqual([
      "9428ec1bbeeb76f787952baff8fc2b0c6500c186fbb11d372a40f2fb14c77a93",
      "699ca930bd0e73f004ccd0cbb7371aa4f64e4dd7abdbaf38a2c91c657e6f3926",
    ]);
  });
});

describe("event bus: log lines of a user event", () => {
  it("a throwing subscriber is logged with the subject userId and no organizationId, and the next one runs", async () => {
    const failure = new Error("boom");
    const received: unknown[] = [];
    const bus = busWith(PROFILE, [
      {
        id: "audit-logs.a",
        run: () => {
          throw failure;
        },
      },
      recorder(received, "audit-logs.b"),
    ]);

    await bus.emit({ organizationId: null, actorUserId: "a-1" }, PROFILE, {
      userId: "u-1",
      fields: ["name"],
    });

    expect(mockLogger.error.mock.calls).toStrictEqual([
      [
        "Event subscriber failed",
        {
          event: "account.profile-updated",
          subscriber: "audit-logs.a",
          module: "audit-logs",
          userId: "u-1",
          error: failure,
        },
      ],
    ]);
    expect(received).toHaveLength(1);
  });

  it("a throwing subscriber of an organization event is still logged with organizationId and no userId", async () => {
    const failure = new Error("boom");

    await busWith(TIMEZONE, {
      id: "audit-logs.a",
      run: () => {
        throw failure;
      },
    }).emit(ORG_ORIGIN, TIMEZONE, { timezone: "Europe/Warsaw" });

    expect(mockLogger.error.mock.calls).toStrictEqual([
      [
        "Event subscriber failed",
        {
          event: "organizations.timezone-changed",
          subscriber: "audit-logs.a",
          module: "audit-logs",
          organizationId: "org-1",
          error: failure,
        },
      ],
    ]);
  });
});

describe("event bus: depth limit of a user event", () => {
  it("a subscriber that emits the same user event again stops after 8 runs and logs the subject once", async () => {
    let runs = 0;
    const bus: EventBus = busWith(PROFILE, {
      id: "audit-logs.again",
      run: async () => {
        runs += 1;
        if (runs < 20) {
          await bus.emit(USER_ORIGIN, PROFILE, {
            userId: "u-2",
            fields: ["name"],
          });
        }
      },
    });

    await expect(
      bus.emit(USER_ORIGIN, PROFILE, { userId: "u-2", fields: ["name"] }),
    ).resolves.toEqual({ afterCommit: expect.any(Function) });

    expect(runs).toBe(8);
    expect(mockLogger.error.mock.calls).toStrictEqual([
      [
        "Event depth exceeded",
        {
          event: "account.profile-updated",
          userId: "u-2",
          error: expect.any(EventError),
        },
      ],
    ]);
  });
});
