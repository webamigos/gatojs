import { describe, expect, it } from "vitest";
import { subscribers } from "@/features/webhooks/subscribers";
import {
  isQueuedSubscriber,
  type AnySubscriber,
  type DomainEvent,
} from "@/shared/lib/events/define-events";

const registered = subscribers as Record<string, AnySubscriber | undefined>;

const DELETED_UPLOAD: DomainEvent = {
  id: "0190a000-0000-7000-8000-000000000001",
  occurredAt: "2026-12-19T10:00:00.000Z",
  name: "uploads.deleted",
  scope: "organization",
  organizationId: "org-1",
  actorUserId: "user-1",
  serviceMode: false,
  impersonatedBy: null,
  payload: { uploadId: "up-1" } as Readonly<unknown>,
};

function queuedFor(name: string) {
  const subscriber = registered[name];
  if (subscriber === undefined || !isQueuedSubscriber(subscriber)) {
    throw new Error(`${name} has no queued subscriber`);
  }
  return subscriber;
}

describe("webhooks subscribers next to api-keys and uploads", () => {
  it("cover exactly the 11 webhook events of core, api-keys and uploads", () => {
    expect(Object.keys(registered).sort()).toEqual([
      "api-keys.created",
      "api-keys.deleted",
      "api-keys.revoked",
      "organizations.member-added",
      "organizations.member-removed",
      "organizations.member-role-changed",
      "organizations.timezone-changed",
      "uploads.deleted",
      "users.invitation-accepted",
      "users.invitation-canceled",
      "users.invited",
    ]);
  });

  it.each([
    "api-keys.created",
    "api-keys.deleted",
    "api-keys.revoked",
    "uploads.deleted",
  ])("%s is queued as a fan-out", (name) => {
    expect(queuedFor(name)).toMatchObject({
      id: `webhooks.fan-out.${name}`,
      queued: { job: "webhooks.fan-out" },
    });
  });

  it("a deleted upload is carried under a key made of its event id", () => {
    const { queued } = queuedFor("uploads.deleted");

    expect(queued.payload(DELETED_UPLOAD)).toEqual({
      eventId: "0190a000-0000-7000-8000-000000000001",
      type: "uploads.deleted",
      occurredAt: "2026-12-19T10:00:00.000Z",
      data: { uploadId: "up-1" },
    });
    expect(queued.jobKey?.(DELETED_UPLOAD)).toBe(
      "webhooks.fan-out:0190a000-0000-7000-8000-000000000001",
    );
  });
});
