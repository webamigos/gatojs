// @vitest-environment node
import { describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { webhookEventNames } from "../webhook-events";

describe("webhook events of the generated catalog", () => {
  it("lists users.invitation-resent without publishing it to webhooks", () => {
    expect(extensionPoints.events.map(({ key }) => key)).toContain(
      "users.invitation-resent",
    );
    expect(webhookEventNames(extensionPoints)).not.toContain(
      "users.invitation-resent",
    );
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
