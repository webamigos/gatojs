import { describe, expect, it } from "vitest";
import { events } from "../events";

const ENDPOINT_ID = "0190a000-0000-7000-8000-000000000001";

describe("webhooks events", () => {
  it.each([
    [
      "webhooks.endpoint-created",
      {
        endpointId: ENDPOINT_ID,
        host: "hooks.example.com",
        events: ["organizations.member-added"],
      },
    ],
    [
      "webhooks.endpoint-updated",
      { endpointId: ENDPOINT_ID, changed: ["url", "description", "events"] },
    ],
    ["webhooks.endpoint-enabled", { endpointId: ENDPOINT_ID }],
    [
      "webhooks.endpoint-disabled",
      { endpointId: ENDPOINT_ID, reason: "manual" },
    ],
    [
      "webhooks.endpoint-disabled",
      { endpointId: ENDPOINT_ID, reason: "failures" },
    ],
    ["webhooks.endpoint-disabled", { endpointId: ENDPOINT_ID, reason: "gone" }],
    ["webhooks.secret-rotated", { endpointId: ENDPOINT_ID }],
    ["webhooks.endpoint-deleted", { endpointId: ENDPOINT_ID }],
    [
      "webhooks.delivery-resent",
      { endpointId: ENDPOINT_ID, deliveryId: "d-1", eventId: "event-1" },
    ],
    ["webhooks.test-sent", { endpointId: ENDPOINT_ID, deliveryId: "d-1" }],
  ] as const)("%s accepts %j and strips every other field", (name, payload) => {
    expect(
      events[name].parse({
        ...payload,
        url: "https://hooks.example.com/hidden-path",
        secret: "whsec_leak",
        secretCiphertext: "leak",
      }),
    ).toEqual(payload);
  });

  it.each([
    ["webhooks.endpoint-created", { endpointId: ENDPOINT_ID }],
    [
      "webhooks.endpoint-updated",
      { endpointId: ENDPOINT_ID, changed: ["secret"] },
    ],
    [
      "webhooks.endpoint-disabled",
      { endpointId: ENDPOINT_ID, reason: "other" },
    ],
    ["webhooks.endpoint-disabled", { endpointId: ENDPOINT_ID }],
    ["webhooks.endpoint-enabled", {}],
    ["webhooks.secret-rotated", {}],
    ["webhooks.endpoint-deleted", {}],
    [
      "webhooks.delivery-resent",
      { endpointId: ENDPOINT_ID, deliveryId: "d-1" },
    ],
    ["webhooks.test-sent", { endpointId: ENDPOINT_ID }],
  ] as const)("%s refuses %j", (name, payload) => {
    expect(events[name].safeParse(payload).success).toBe(false);
  });
});
