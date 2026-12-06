import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { coreEvents } from "../core-events";
import type { DomainEvent } from "../define-events";
import { createEventBus } from "../event-bus";

describe("createEventBus: a subscriber map entry set to undefined", () => {
  it("registers no subscriber for it and still delivers to the others", async () => {
    const received: DomainEvent[] = [];
    const bus = createEventBus({
      core: coreEvents,
      events: [],
      subscribers: [
        {
          module: "probe",
          value: {
            "users.invited": undefined,
            "users.invitation-canceled": {
              id: "probe.canceled",
              run: (event: DomainEvent) => {
                received.push(event);
              },
            },
          },
        },
      ] as unknown as Parameters<typeof createEventBus>[0]["subscribers"],
    });

    const origin = { organizationId: "org-a", actorUserId: "u1" };

    await bus.emit(origin, "users.invited", {
      invitationId: "i1",
      email: "a@b.c",
      role: "member",
    });
    await bus.emit(origin, "users.invitation-canceled", { invitationId: "i1" });

    expect(received.map((event) => event.name)).toEqual([
      "users.invitation-canceled",
    ]);
  });
});
