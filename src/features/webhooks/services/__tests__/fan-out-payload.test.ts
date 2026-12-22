import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type { DomainEvent } from "@/shared/lib/events/define-events";
import { fanOutPayload, WEBHOOK_MAX_DATA_BYTES } from "../fan-out-payload";

const EMPTY_BLOB_BYTES = 11;

function eventWith(payload: unknown): DomainEvent {
  return {
    id: "0190a000-0000-7000-8000-000000000001",
    occurredAt: "2026-12-19T10:00:00.000Z",
    name: "uploads.deleted",
    scope: "organization",
    organizationId: "org-1",
    actorUserId: "user-1",
    serviceMode: true,
    impersonatedBy: "user-2",
    payload: payload as Readonly<unknown>,
  };
}

function blobOf(bytes: number, character = "x") {
  const characterBytes = Buffer.byteLength(character, "utf8");
  return {
    blob: character.repeat((bytes - EMPTY_BLOB_BYTES) / characterBytes),
  };
}

describe("fanOutPayload", () => {
  it("limits the data to 48 KB", () => {
    expect(WEBHOOK_MAX_DATA_BYTES).toBe(49_152);
  });

  it("carries the event without the people behind it", () => {
    expect(fanOutPayload(eventWith({ uploadId: "up-1" }))).toEqual({
      eventId: "0190a000-0000-7000-8000-000000000001",
      type: "uploads.deleted",
      occurredAt: "2026-12-19T10:00:00.000Z",
      data: { uploadId: "up-1" },
    });
  });

  it("carries data of exactly 49152 bytes", () => {
    const data = blobOf(49_152);

    const payload = fanOutPayload(eventWith(data));

    expect(payload.data).toEqual(data);
    expect(payload).not.toHaveProperty("dataBytes");
  });

  it("replaces data of 49153 bytes with its size", () => {
    expect(fanOutPayload(eventWith(blobOf(49_153)))).toEqual({
      eventId: "0190a000-0000-7000-8000-000000000001",
      type: "uploads.deleted",
      occurredAt: "2026-12-19T10:00:00.000Z",
      data: null,
      dataBytes: 49_153,
    });
  });

  it("counts UTF-8 bytes, not characters", () => {
    expect(fanOutPayload(eventWith(blobOf(60_011, "ż")))).toMatchObject({
      data: null,
      dataBytes: 60_011,
    });
  });

  test.prop([fc.string({ unit: "binary", maxLength: 40_000 })])(
    "never makes a job payload over the default envelope limit",
    (blob) => {
      const payload = fanOutPayload(eventWith({ blob }));

      expect(
        Buffer.byteLength(JSON.stringify(payload), "utf8"),
      ).toBeLessThanOrEqual(50_000);
    },
  );
});
