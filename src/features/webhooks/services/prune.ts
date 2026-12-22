import "server-only";

import type { SystemJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { deleteInBatches, type DeleteBatch } from "./delete-in-batches";

const DAY_MS = 24 * 60 * 60 * 1000;

function deleteOldDeliveries(
  organizationId: string,
  cutoff: Date,
): DeleteBatch {
  return (limit) =>
    prisma.webhookDelivery.deleteMany({
      where: {
        organizationId,
        createdAt: { lt: cutoff },
        status: { not: "pending" },
      },
      limit,
    });
}

function deleteOldEvents(organizationId: string, cutoff: Date): DeleteBatch {
  return (limit) =>
    prisma.webhookEvent.deleteMany({
      where: {
        organizationId,
        createdAt: { lt: cutoff },
        // WHY: deleting an event cascades to its deliveries, also to a recent resend.
        deliveries: { none: {} },
      },
      limit,
    });
}

async function forgetExpiredSecrets(
  organizationId: string,
  now: Date,
): Promise<void> {
  await prisma.webhookEndpoint.updateMany({
    where: { organizationId, previousSecretExpiresAt: { lte: now } },
    data: { previousSecretCiphertext: null, previousSecretExpiresAt: null },
  });
}

export async function pruneWebhookLog(
  { days }: { days: number },
  ctx: SystemJobContext,
): Promise<void> {
  const now = new Date();
  const cutoff = new Date(now.getTime() - days * DAY_MS);
  const organizations = await prisma.organization.findMany();
  let deliveries = 0;
  let events = 0;
  for (const { id } of organizations) {
    ctx.signal.throwIfAborted();
    await forgetExpiredSecrets(id, now);
    deliveries += await deleteInBatches(
      deleteOldDeliveries(id, cutoff),
      ctx.signal,
    );
    events += await deleteInBatches(deleteOldEvents(id, cutoff), ctx.signal);
  }
  ctx.log.info("webhook log pruned", { deliveries, events });
}
