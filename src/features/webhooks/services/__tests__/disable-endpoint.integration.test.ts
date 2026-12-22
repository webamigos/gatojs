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
import { describeEndpointHealth } from "../../__tests__/health-scenarios-fixture";

const harness = { store: "Postgres", reset: resetDatabase };

describeEndpointHealth(harness);
