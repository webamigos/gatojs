import { vi } from "vitest";

vi.mock("@/server-registry.generated", async () => {
  const { deliveryRegistry } =
    await import("@/features/webhooks/__tests__/delivery-registry-fixture");
  return deliveryRegistry();
});
vi.mock("@/shared/lib/jobs/enqueue-job", async () => {
  const { recordEnqueue } =
    await import("@/features/webhooks/__tests__/queue-probe-fixture");
  return { enqueueJob: recordEnqueue };
});
vi.mock("@/shared/lib/auth", () => ({ auth: { api: {} } }));

import { resetDatabase } from "@/test/integration/database";
import {
  describePrune,
  describeRecover,
} from "../../__tests__/sweep-scenarios-fixture";

const harness = { store: "Postgres", reset: resetDatabase };

describePrune(harness);
describeRecover(harness);
