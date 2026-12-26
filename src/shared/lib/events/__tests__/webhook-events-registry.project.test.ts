// @vitest-environment node
import { describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { moduleEvents } from "@/server-registry.generated";
import { coreEvents } from "../core-events";
import { webhookEventProblems } from "../webhook-events";

describe("webhook events of the installed modules", () => {
  it("every webhook event is an organization event declared on the bus", () => {
    expect(
      webhookEventProblems({
        catalog: extensionPoints,
        core: coreEvents,
        events: moduleEvents,
      }),
    ).toEqual([]);
  });
});
