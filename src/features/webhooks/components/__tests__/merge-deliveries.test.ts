import { fc, test } from "@fast-check/vitest";
import { describe, expect } from "vitest";
import type { WebhookDeliveryRow } from "../../contracts/webhook.types";
import { mergeDeliveries } from "../merge-deliveries";

const row = fc
  .integer({ min: 1, max: 12 })
  .map((number): WebhookDeliveryRow => ({
    id: `d-${number}`,
    type: "uploads.deleted",
    status: "failed",
    attempts: 1,
    lastStatusCode: 503,
    lastError: "http-status",
    createdAt: new Date("2026-12-19T10:00:00.000Z"),
  }));
const page = fc.record({
  items: fc.uniqueArray(row, { selector: ({ id }) => id, maxLength: 12 }),
  nextCursor: fc.constantFrom(null, "cursor-1", "cursor-2"),
});

describe("mergeDeliveries", () => {
  test.prop([page, fc.option(page)])(
    "starts with the whole newest page and has no delivery twice",
    (newest, loaded) => {
      const { items } = mergeDeliveries(newest, loaded);
      const ids = items.map(({ id }) => id);

      expect(items.slice(0, newest.items.length)).toEqual(newest.items);
      expect(new Set(ids).size).toBe(ids.length);
    },
  );

  test.prop([page, fc.option(page)])(
    "adds nothing to a newest page that is the complete log",
    (newest, loaded) => {
      const complete = { items: newest.items, nextCursor: null };

      expect(mergeDeliveries(complete, loaded)).toEqual(complete);
    },
  );
});
