import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { events } from "../events";
import catalog from "../extension-points.json";
import uploadsModule from "../module";

describe("uploads module commands and events", () => {
  it("module.ts declares exactly the uploads.delete command", () => {
    expect(uploadsModule.commands).toEqual(["uploads.delete"]);
  });

  it("events.ts declares exactly uploads.created and uploads.deleted", () => {
    expect(Object.keys(events).sort()).toEqual([
      "uploads.created",
      "uploads.deleted",
    ]);
  });

  it("uploads.deleted carries { uploadId: string }", () => {
    expect(
      events["uploads.deleted"].safeParse({ uploadId: "upload-1" }),
    ).toMatchObject({ success: true, data: { uploadId: "upload-1" } });
  });

  it.each([{}, { uploadId: 5 }, { id: "upload-1" }])(
    "uploads.deleted rejects the payload %j",
    (payload) => {
      expect(events["uploads.deleted"].safeParse(payload).success).toBe(false);
    },
  );

  it("uploads.deleted does not declare organizationId", () => {
    expect(Object.keys(events["uploads.deleted"].shape)).toEqual(["uploadId"]);
  });

  it("uploads.created carries the id, purpose, type and size, and drops the file name", () => {
    const created = (events as Record<string, z.ZodObject>)["uploads.created"];

    expect(
      created?.safeParse({
        uploadId: "upload-1",
        purpose: "editor-image",
        mimeType: "image/png",
        size: 0,
        fileName: "jan-kowalski-contract.png",
      }),
    ).toEqual({
      success: true,
      data: {
        uploadId: "upload-1",
        purpose: "editor-image",
        mimeType: "image/png",
        size: 0,
      },
    });
  });

  it.each([
    { uploadId: 5 },
    { purpose: undefined },
    { mimeType: null },
    { size: -1 },
    { size: 1.5 },
    { size: "10" },
  ])("uploads.created rejects a payload with %j", (invalid) => {
    const created = (events as Record<string, z.ZodObject>)["uploads.created"];

    expect(
      created?.safeParse({
        uploadId: "upload-1",
        purpose: "editor-image",
        mimeType: "image/png",
        size: 10,
        ...invalid,
      }).success,
    ).toBe(false);
  });

  it("uploads.created is experimental in the catalog and is not a webhook event", () => {
    const created = (
      catalog.events as Record<string, { stability: string; webhook?: boolean }>
    )["uploads.created"];

    expect(created?.stability).toBe("experimental");
    expect(created).not.toHaveProperty("webhook");
  });
});
