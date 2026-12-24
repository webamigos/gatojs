// @vitest-environment node
import { describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { moduleEvents } from "@/server-registry.generated";
import { coreEvents } from "../core-events";
import { webhookEventNames, webhookEventProblems } from "../webhook-events";

describe("webhook events of the generated catalog", () => {
  it("lists users.invitation-resent without publishing it to webhooks", () => {
    expect(extensionPoints.events.map(({ key }) => key)).toContain(
      "users.invitation-resent",
    );
    expect(webhookEventNames(extensionPoints)).not.toContain(
      "users.invitation-resent",
    );
  });

  it("every webhook event is an organization event declared on the bus", () => {
    expect(
      webhookEventProblems({
        catalog: extensionPoints,
        core: coreEvents,
        events: moduleEvents,
      }),
    ).toEqual([]);
  });

  it.each([
    "organizations.member-added",
    "organizations.member-removed",
    "organizations.member-role-changed",
    "organizations.timezone-changed",
    "users.invitation-accepted",
    "users.invitation-canceled",
    "users.invited",
  ])("publishes the core event %s", (name) => {
    expect(webhookEventNames(extensionPoints)).toContain(name);
  });

  it.each([
    "organizations.created",
    "organizations.deleted",
    "auth.signed-up",
    "users.impersonation-started",
    "users.impersonation-stopped",
  ])("does not publish the core event %s", (name) => {
    expect(webhookEventNames(extensionPoints)).not.toContain(name);
  });
});
