import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  organization: { findMany: vi.fn() },
  webhookEndpoint: { updateMany: vi.fn() },
  webhookDelivery: { deleteMany: vi.fn() },
  webhookEvent: { findFirst: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock("@/shared/lib/prisma", () => ({ prisma: db }));
vi.mock("@/server-registry.generated", async () => {
  const { deliveryRegistry, setUnitEnv } =
    await import("@/features/webhooks/__tests__/delivery-registry-fixture");
  setUnitEnv();
  return deliveryRegistry();
});
vi.mock("@/shared/lib/jobs/enqueue-job", async () => {
  const { recordEnqueue } =
    await import("@/features/webhooks/__tests__/queue-probe-fixture");
  return { enqueueJob: recordEnqueue };
});

import { ORG_A } from "../../__tests__/delivery-world-fixture";
import { prune } from "../../__tests__/sweep-scenarios-fixture";

let worker: AbortController;

async function fullBatchWhileWorkerStops() {
  worker.abort(new Error("worker stops"));
  return { count: 5000 };
}

beforeEach(() => {
  worker = new AbortController();
  db.organization.findMany.mockReset().mockResolvedValue([{ id: ORG_A }]);
  db.webhookEndpoint.updateMany.mockReset().mockResolvedValue({ count: 0 });
  db.webhookDelivery.deleteMany.mockReset().mockResolvedValue({ count: 0 });
  db.webhookEvent.findFirst.mockReset().mockResolvedValue(null);
  db.$transaction.mockReset().mockResolvedValue({ count: 0 });
});

describe("webhooks.prune that is aborted during a batch", () => {
  it("of deliveries fails and starts no other batch", async () => {
    db.webhookDelivery.deleteMany.mockImplementationOnce(
      fullBatchWhileWorkerStops,
    );

    await expect(prune(worker.signal)).rejects.toThrow("worker stops");

    expect(db.webhookDelivery.deleteMany).toHaveBeenCalledTimes(1);
    expect(db.webhookEvent.findFirst).not.toHaveBeenCalled();
  });

  it("of events fails and starts no other batch", async () => {
    db.webhookEvent.findFirst.mockResolvedValue({ id: "event-1" });
    db.$transaction.mockImplementationOnce(fullBatchWhileWorkerStops);

    await expect(prune(worker.signal)).rejects.toThrow("worker stops");

    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });
});
