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
    moduleEvents: [],
    moduleSchedules: [],
    jobRuntimes: [{ enqueue }],
    moduleJobs: [
      {
        module: "invoices",
        value: {
          "invoices.cleanup": {
            scope: "organization",
            payload: z.object({ invitationId: z.string() }),
            run: () => undefined,
          },
        },
      },
    ],
    moduleSubscribers: [
      {
        module: "invoices",
        value: {
          "users.invited": {
            id: "invoices.cleanup-upload",
            queued: {
              job: "invoices.cleanup",
              payload: (event: { payload: { invitationId: string } }) => ({
                invitationId: event.payload.invitationId,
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
      "users.invited",
      { invitationId: "i1", email: "a@b.c", role: "member" },
    );

    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue.mock.calls[0]?.[0]).toMatchObject({
      job: "invoices.cleanup",
      organizationId: "org-a",
      envelope: {
        organizationId: "org-a",
        actorUserId: "u1",
        serviceMode: true,
        payload: { invitationId: "i1" },
      },
    });
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("błąd runtime jest logowany, a emitEvent się kończy", async () => {
    enqueue.mockRejectedValue(new Error("insert failed"));

    await expect(
      emitEvent(
        { organizationId: "org-a", actorUserId: "u1" },
        "users.invited",
        { invitationId: "i1", email: "a@b.c", role: "member" },
      ),
    ).resolves.toEqual({ afterCommit: expect.any(Function) });

    expect(mockLogger.error).toHaveBeenCalledWith(
      "Event subscriber failed",
      expect.objectContaining({ subscriber: "invoices.cleanup-upload" }),
    );
  });
});
