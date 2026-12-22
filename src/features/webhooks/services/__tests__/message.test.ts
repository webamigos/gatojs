import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { webhookBody } from "../message";

const EVENT = {
  id: "0190a000-0000-7000-8000-000000000001",
  type: "uploads.deleted",
  occurredAt: "2026-12-19T10:00:00.000Z",
  organizationId: "org-1",
  data: { uploadId: "up-1" },
};

describe("webhookBody", () => {
  it("writes the five fields in the documented order", () => {
    expect(webhookBody(EVENT)).toBe(
      '{"id":"0190a000-0000-7000-8000-000000000001","type":"uploads.deleted","timestamp":"2026-12-19T10:00:00.000Z","organizationId":"org-1","data":{"uploadId":"up-1"}}',
    );
  });

  it("writes nothing else that the caller passes", () => {
    const body = webhookBody({
      ...EVENT,
      actorUserId: "user-1",
      serviceMode: true,
    } as typeof EVENT);

    expect(Object.keys(JSON.parse(body) as object)).toEqual([
      "id",
      "type",
      "timestamp",
      "organizationId",
      "data",
    ]);
  });

  test.prop([fc.dictionary(fc.string(), fc.string())])(
    "keeps any data readable for the receiver",
    (data) => {
      const { data: received } = JSON.parse(
        webhookBody({ ...EVENT, data }),
      ) as {
        data: unknown;
      };

      expect(JSON.stringify(received)).toBe(JSON.stringify(data));
    },
  );
});
