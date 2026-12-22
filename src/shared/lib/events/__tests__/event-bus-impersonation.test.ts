// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { coreEvents } from "../core-events";
import type { DomainEvent } from "../define-events";
import { createEventBus } from "../event-bus";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const INVITED_PAYLOAD = {
  invitationId: "i1",
  email: "a@b.c",
  role: "member",
};

const recorded: { kind: string; data: Record<string, unknown> }[] = [];

function receivingBus(received: DomainEvent[]) {
  return createEventBus({
    core: coreEvents,
    events: [],
    subscribers: [
      {
        module: "probe",
        value: {
          "users.invited": {
            id: "probe.record",
            run: (event: DomainEvent) => {
              received.push(event);
            },
          },
        },
      },
    ] as unknown as Parameters<typeof createEventBus>[0]["subscribers"],
  });
}

beforeEach(() => {
  recorded.length = 0;
  mockLogger.error.mockReset();
  removeDevtoolsSink();
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("createEventBus: impersonatedBy comes only from the origin", () => {
  it("an origin with impersonatedBy u-admin delivers it with the actor unchanged", async () => {
    const received: DomainEvent[] = [];

    await receivingBus(received).emit(
      {
        organizationId: "org-a",
        actorUserId: "u-target",
        impersonatedBy: "u-admin",
      },
      "users.invited",
      INVITED_PAYLOAD,
    );

    expect(received).toStrictEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invited",
        scope: "organization",
        organizationId: "org-a",
        actorUserId: "u-target",
        serviceMode: false,
        impersonatedBy: "u-admin",
        payload: { invitationId: "i1", email: "a@b.c", role: "member" },
      },
    ]);
  });

  it("an origin without impersonatedBy delivers null, not undefined", async () => {
    const received: DomainEvent[] = [];

    await receivingBus(received).emit(
      { organizationId: "org-a", actorUserId: "u1" },
      "users.invited",
      INVITED_PAYLOAD,
    );

    expect(received).toHaveLength(1);
    expect(received[0]).toHaveProperty("impersonatedBy", null);
  });

  it("an origin with impersonatedBy null delivers null", async () => {
    const received: DomainEvent[] = [];

    await receivingBus(received).emit(
      { organizationId: "org-a", actorUserId: "u1", impersonatedBy: null },
      "users.invited",
      INVITED_PAYLOAD,
    );

    expect(received[0]).toHaveProperty("impersonatedBy", null);
  });

  it("impersonatedBy smuggled into the payload reaches neither the event field nor the payload", async () => {
    const received: DomainEvent[] = [];

    await receivingBus(received).emit(
      { organizationId: "org-a", actorUserId: "u1" },
      "users.invited",
      {
        ...INVITED_PAYLOAD,
        impersonatedBy: "u-admin",
      } as typeof INVITED_PAYLOAD,
    );

    expect(received[0].impersonatedBy).toBeNull();
    expect(received[0].payload).not.toHaveProperty("impersonatedBy");
  });

  it("impersonatedBy in the payload does not replace the one of the origin", async () => {
    const received: DomainEvent[] = [];

    await receivingBus(received).emit(
      {
        organizationId: "org-a",
        actorUserId: "u-target",
        impersonatedBy: "u-admin",
      },
      "users.invited",
      {
        ...INVITED_PAYLOAD,
        impersonatedBy: "u-other",
      } as typeof INVITED_PAYLOAD,
    );

    expect(received[0].impersonatedBy).toBe("u-admin");
  });

  it("the delivered event is frozen: assigning impersonatedBy fails", async () => {
    const received: DomainEvent[] = [];

    await receivingBus(received).emit(
      {
        organizationId: "org-a",
        actorUserId: "u-target",
        impersonatedBy: "u-admin",
      },
      "users.invited",
      INVITED_PAYLOAD,
    );

    expect(Object.isFrozen(received[0])).toBe(true);
    expect(() => {
      (received[0] as { impersonatedBy: string | null }).impersonatedBy = null;
    }).toThrow(TypeError);
    expect(received[0].impersonatedBy).toBe("u-admin");
  });

  it("a non-string impersonatedBy on the origin does not reach the subscriber as a truthy value", async () => {
    const received: DomainEvent[] = [];

    await receivingBus(received).emit(
      {
        organizationId: "org-a",
        actorUserId: "u1",
        impersonatedBy: undefined,
      },
      "users.invited",
      INVITED_PAYLOAD,
    );

    expect(received[0].impersonatedBy).toBeNull();
  });

  it("the dev console record carries the impersonating actor", async () => {
    installDevtoolsSink(
      {
        record: (kind, data) => {
          recorded.push({ kind, data: data as Record<string, unknown> });
        },
      },
      vi.fn(),
    );

    await receivingBus([]).emit(
      {
        organizationId: "org-a",
        actorUserId: "u-target",
        impersonatedBy: "u-admin",
      },
      "users.invited",
      INVITED_PAYLOAD,
    );

    const entries = recorded.filter((entry) => entry.kind === "event");
    expect(entries).toHaveLength(1);
    expect(entries[0].data).toMatchObject({
      name: "users.invited",
      actorUserId: "u-target",
      impersonatedBy: "u-admin",
    });
  });

  it("the dev console record of an event without impersonation has impersonatedBy null", async () => {
    installDevtoolsSink(
      {
        record: (kind, data) => {
          recorded.push({ kind, data: data as Record<string, unknown> });
        },
      },
      vi.fn(),
    );

    await receivingBus([]).emit(
      { organizationId: "org-a", actorUserId: "u1" },
      "users.invited",
      INVITED_PAYLOAD,
    );

    const entries = recorded.filter((entry) => entry.kind === "event");
    expect(entries[0].data).toHaveProperty("impersonatedBy", null);
  });
});
