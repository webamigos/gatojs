import { vi } from "vitest";

vi.mock("@/shared/lib/prisma", async () => {
  const { memoryPrisma } =
    await import("@/features/webhooks/__tests__/memory-prisma-fixture");
  return { prisma: memoryPrisma };
});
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

import { resetMemoryPrisma } from "../../__tests__/memory-prisma-fixture";
import {
  describePrune,
  describeRecover,
} from "../../__tests__/sweep-scenarios-fixture";

const harness = {
  store: "memory",
  reset: async () => resetMemoryPrisma(),
};

describePrune(harness);
describeRecover(harness);
