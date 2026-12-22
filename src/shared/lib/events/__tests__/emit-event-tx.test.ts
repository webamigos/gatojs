// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { enqueue, received, mockLogger } = vi.hoisted(() => ({
  enqueue: vi.fn(),
  received: [] as unknown[],
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/server-registry.generated", async () => {
  const { z } = await import("zod");
  const subscribersOf = (name: string) => [
    {
      id: `probe.${name}-plain`,
      run: (event: { name: string; payload: unknown }) => {
        received.push([event.name, event.payload]);
      },
    },
    {
      id: `probe.${name}-queued`,
      queued: {
        job: `probe.${name}`,
        payload: () => ({ subject: "s-1" }),
      },
    },
  ];
  const job = (scope: string) => ({
    scope,
    payload: z.object({ subject: z.string() }),
    run: () => undefined,
  });
  return {
    gatoConfig: {},
    moduleSchedules: [],
    jobRuntimes: [{ enqueue }],
    moduleEvents: [
      {
        module: "uploads",
        value: { "uploads.deleted": z.object({ uploadId: z.string() }) },
      },
    ],
    moduleJobs: [
      {
        module: "probe",
        value: {
          "probe.upload": job("organization"),
          "probe.profile": job("system"),
        },
      },
    ],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "uploads.deleted": subscribersOf("upload"),
          "account.profile-updated": subscribersOf("profile"),
        },
      },
    ],
  };
});

import type { EventName } from "../define-events";
import { emitEvent } from "../emit-event";

const TX = { client: "tx-1" };
const DELETED = "uploads.deleted" as EventName;

function emitDeleted(options?: { tx?: unknown }) {
  return emitEvent(
    { organizationId: "org-1", actorUserId: "u-1" } as never,
    DELETED,
    { uploadId: "up-1" } as never,
    options,
  );
}

beforeEach(() => {
  received.length = 0;
  enqueue.mockReset();
  enqueue.mockResolvedValue({ outboxId: "o1", duplicate: false });
  mockLogger.error.mockReset();
});

describe("emitEvent with tx outside a command", () => {
  it("writes the outbox entry through the transaction and holds the plain subscriber until afterCommit", async () => {
    const { afterCommit } = await emitDeleted({ tx: TX });

    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue.mock.calls[0]?.[0]).toMatchObject({
      job: "probe.upload",
      organizationId: "org-1",
      envelope: {
        organizationId: "org-1",
        actorUserId: "u-1",
        payload: { subject: "s-1" },
      },
    });
    expect(enqueue.mock.calls[0]?.[1]?.tx).toBe(TX);
    expect(received).toEqual([]);

    await afterCommit();
    await afterCommit();

    expect(received).toEqual([["uploads.deleted", { uploadId: "up-1" }]]);
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it("a failing outbox insert rejects the emit and the plain subscriber never runs", async () => {
    const failure = new Error("insert failed");
    enqueue.mockRejectedValue(failure);

    await expect(emitDeleted({ tx: TX })).rejects.toBe(failure);

    expect(received).toEqual([]);
  });

  it("a user event writes a system entry without an organization through the transaction", async () => {
    await emitEvent(
      { organizationId: null, actorUserId: "u-1" },
      "account.profile-updated",
      { userId: "u-1", fields: ["name"] },
      { tx: TX },
    );

    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue.mock.calls[0]?.[0]).toMatchObject({
      job: "probe.profile",
      organizationId: null,
      envelope: {
        organizationId: null,
        actorUserId: "u-1",
        serviceMode: false,
        payload: { subject: "s-1" },
      },
    });
    expect(enqueue.mock.calls[0]?.[1]?.tx).toBe(TX);
  });

  it("without tx both kinds are delivered at once and afterCommit delivers nothing more", async () => {
    const { afterCommit } = await emitDeleted();

    expect(enqueue.mock.calls[0]?.[1]?.tx).toBeUndefined();
    expect(received).toEqual([["uploads.deleted", { uploadId: "up-1" }]]);
    await afterCommit();
    expect(received).toEqual([["uploads.deleted", { uploadId: "up-1" }]]);
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
});
