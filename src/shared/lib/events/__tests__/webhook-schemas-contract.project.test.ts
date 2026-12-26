// @vitest-environment node
import { describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { moduleEvents } from "@/server-registry.generated";
import { checkWebhookSchemaFiles } from "../../../../../scripts/lib/webhook-schemas-files";
import { coreEvents } from "../core-events";
import { webhookSchemaSnapshot } from "../webhook-schemas";

describe("the payload contract of the webhook events", () => {
  it("matches webhook-schemas.gato.json and webhook-schemas.project.json", async () => {
    expect(
      await checkWebhookSchemaFiles({
        root: process.cwd(),
        current: webhookSchemaSnapshot({
          catalog: extensionPoints,
          core: coreEvents,
          events: moduleEvents,
        }),
        env: process.env,
      }),
    ).toEqual([]);
  });
});
