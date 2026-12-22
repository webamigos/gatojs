import { prisma } from "@/shared/lib/prisma";
import {
  disableLockedEndpoint,
  lockEndpoint,
  type DisableReason,
} from "../services/endpoint-health";
import { asOrganizationJob, ENDPOINT_A, ORG_A } from "./delivery-world-fixture";

export function disableAutomatically(
  reason: DisableReason,
  { organizationId = ORG_A, endpointId = ENDPOINT_A } = {},
): Promise<void> {
  const ref = { endpointId, organizationId };
  return asOrganizationJob(organizationId, async () => {
    const report = await prisma.$transaction(async (tx) => {
      await lockEndpoint(tx, ref);
      return disableLockedEndpoint(tx, ref, {
        reason,
        error: null,
        now: new Date(),
      });
    });
    await report?.();
  });
}
