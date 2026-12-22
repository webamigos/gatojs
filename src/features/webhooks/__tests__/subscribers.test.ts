import { describe, expect, it } from "vitest";
import {
  isQueuedSubscriber,
  type AnySubscriber,
  type DomainEvent,
} from "@/shared/lib/events/define-events";
import { subscribers } from "../subscribers";

const CORE_WEBHOOK_EVENTS = [
  "organizations.member-added",
  "organizations.member-removed",
  "organizations.member-role-changed",
  "organizations.timezone-changed",
  "users.invitation-accepted",
  "users.invitation-canceled",
  "users.invited",
];

const registered = subscribers as Record<string, AnySubscriber | undefined>;

function changedTimezone(payload: unknown): DomainEvent {
  return {
    id: "0190a000-0000-7000-8000-000000000001",
    occurredAt: "2026-12-19T10:00:00.000Z",
    name: "organizations.timezone-changed",
    scope: "organization",
    organizationId: "org-1",
    actorUserId: "user-1",
    serviceMode: false,
    impersonatedBy: null,
    payload: payload as Readonly<unknown>,
  };
}

function queuedFor(name: string) {
  const subscriber = registered[name];
  if (subscriber === undefined || !isQueuedSubscriber(subscriber)) {
    throw new Error(`${name} has no queued subscriber`);
  }
  return subscriber;
}

describe("webhooks subscribers", () => {
  it("cover every core webhook event and no event of another kind", () => {
    expect(Object.keys(registered).sort()).toEqual(
      expect.arrayContaining(CORE_WEBHOOK_EVENTS),
    );
    expect(
      Object.keys(registered).filter((name) => name.startsWith("webhooks.")),
    ).toEqual([]);
    expect(registered["users.banned"]).toBeUndefined();
    expect(registered["jobs.failed"]).toBeUndefined();
  });

  it.each(CORE_WEBHOOK_EVENTS)("%s is queued as a fan-out", (name) => {
    expect(queuedFor(name)).toMatchObject({
      id: `webhooks.fan-out.${name}`,
      queued: { job: "webhooks.fan-out" },
    });
  });

  it("carry the event under a key made of its id", () => {
    const { queued } = queuedFor("organizations.timezone-changed");
    const event = changedTimezone({
      previous: null,
      timezone: "Europe/Warsaw",
    });

    expect(queued.payload(event)).toEqual({
      eventId: "0190a000-0000-7000-8000-000000000001",
      type: "organizations.timezone-changed",
      occurredAt: "2026-12-19T10:00:00.000Z",
      data: { previous: null, timezone: "Europe/Warsaw" },
    });
    expect(queued.jobKey?.(event)).toBe(
      "webhooks.fan-out:0190a000-0000-7000-8000-000000000001",
    );
  });

  it("carry only the size of an oversized event", () => {
    const { queued } = queuedFor("organizations.timezone-changed");

    expect(
      queued.payload(changedTimezone({ blob: "x".repeat(60_000) })),
    ).toMatchObject({ data: null, dataBytes: 60_011 });
  });
});
