import { flushCallLogOnShutdown } from "@/shared/lib/call-log/shutdown";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";

const ROW = {
  organizationId: true,
  credentialType: true,
  credentialId: true,
  userId: true,
  operation: true,
  method: true,
  status: true,
  outcome: true,
  reason: true,
  durationMs: true,
  count: true,
  correlationId: true,
} as const;

export type StoredCall = Awaited<ReturnType<typeof storedCalls>>[number];

// WHY: the shutdown step also writes the sums of refusals whose minute is still open, so no test
// waits for a minute to end.
export async function storedCalls() {
  await flushCallLogOnShutdown(10_000);
  return withoutTenantScope("test: the calls of every organization", () =>
    prisma.apiCallLog.findMany({ select: ROW, orderBy: { id: "asc" } }),
  );
}
