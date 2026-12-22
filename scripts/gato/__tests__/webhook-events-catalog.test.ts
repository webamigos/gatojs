// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { webhookEventNames } from "@/shared/lib/events/webhook-events";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const WEBHOOK_EVENTS = [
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
];

describe("the webhook events GatoJS publishes", () => {
  it("are exactly the 11 events of the webhooks spec", () => {
    expect(webhookEventNames(extensionPoints)).toEqual(WEBHOOK_EVENTS);
  });

  it("are the rows with yes in the Webhook column of EXTENSION_POINTS.md", () => {
    const names = readFileSync(
      path.join(repoRoot, "EXTENSION_POINTS.md"),
      "utf8",
    )
      .split(/\r?\n/)
      .filter((line) => line.endsWith(" | yes |"))
      .map((line) => line.split("`")[1]);

    expect(names).toEqual(WEBHOOK_EVENTS);
  });
});
