import { beforeEach, describe, expect, it, vi } from "vitest";

const { enqueue, mockLogger } = vi.hoisted(() => ({
  enqueue: vi.fn(),
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/server-registry.generated", async () => {
  const { z } = await import("zod");
  return {
    gatoConfig: {},
    moduleEvents: [
      {
        module: "uploads",
        value: { "uploads.deleted": z.object({ uploadId: z.string() }) },
      },
    ],
    moduleSchedules: [],
    jobRuntimes: [{ enqueue }],
    moduleJobs: [
      {
        module: "invoices",
        value: {
          "invoices.cleanup": {
            scope: "organization",
            payload: z.object({ uploadId: z.string() }),
            run: () => undefined,
          },
        },
      },
    ],
    moduleSubscribers: [
      {
        module: "invoices",
        value: {
          "uploads.deleted": {
            id: "invoices.cleanup-upload",
            queued: {
              job: "invoices.cleanup",
              payload: (event: { payload: { uploadId: string } }) => ({
                uploadId: event.payload.uploadId,
              }),
            },
          },
        },
      },
    ],
  };
});

import { emitEvent } from "@/shared/lib/events";

beforeEach(() => {
  vi.clearAllMocks();
  enqueue.mockResolvedValue({ outboxId: "o1", duplicate: false });
});

describe("emitEvent z subskrybentem queued", () => {
  it("zapisuje wpis outboxa joba z organizacją, aktorem i payloadem zdarzenia", async () => {
    await emitEvent(
      { organizationId: "org-a", actorUserId: "u1", serviceMode: true },
      "uploads.deleted",
      { uploadId: "up1" },
    );

    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue.mock.calls[0]?.[0]).toMatchObject({
      job: "invoices.cleanup",
      organizationId: "org-a",
      envelope: {
        organizationId: "org-a",
        actorUserId: "u1",
        serviceMode: true,
        payload: { uploadId: "up1" },
      },
    });
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("błąd runtime jest logowany, a emitEvent się kończy", async () => {
    enqueue.mockRejectedValue(new Error("insert failed"));

    await expect(
      emitEvent(
        { organizationId: "org-a", actorUserId: "u1" },
        "uploads.deleted",
        { uploadId: "up1" },
      ),
    ).resolves.toBeUndefined();

    expect(mockLogger.error).toHaveBeenCalledWith(
      "Event subscriber failed",
      expect.objectContaining({ subscriber: "invoices.cleanup-upload" }),
    );
  });
});
