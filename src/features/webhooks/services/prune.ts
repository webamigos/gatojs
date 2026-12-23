import "server-only";

import {
  deleteInBatches,
  type DeleteBatch,
} from "@/shared/lib/delete-in-batches";
import type { SystemJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import { MANUAL_DELIVERY_LOCK } from "./delivery-job";

const DAY_MS = 24 * 60 * 60 * 1000;
const DELETE_BATCH_SIZE = 5000;
// WHY: the delete waits for resends that hold the lock, longer than the default 5 s.
const DELETE_TIMEOUT_MS = 60_000;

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
  const where = {
    organizationId,
    createdAt: { lt: cutoff },
    // WHY: deleting an event cascades to its deliveries, also to a recent resend.
    deliveries: { none: {} },
  };
  return async (limit) => {
    const oldEvent = await prisma.webhookEvent.findFirst({
      where,
      select: { id: true },
    });
    if (oldEvent === null) {
      return { count: 0 };
    }
    return prisma.$transaction(
      async (tx) => {
        // WHY: a resend of an old event adds its delivery under this lock; without it the delete
        // could miss the new delivery and cascade to it.
        await lockForOrganization(tx, organizationId, MANUAL_DELIVERY_LOCK);
        return tx.webhookEvent.deleteMany({ where, limit });
      },
      { timeout: DELETE_TIMEOUT_MS },
    );
  };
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
  const batches = {
    batchSize: DELETE_BATCH_SIZE,
    shouldContinue: () => {
      ctx.signal.throwIfAborted();
      return true;
    },
  };
  const organizations = await prisma.organization.findMany();
  let deliveries = 0;
  let events = 0;
  for (const { id } of organizations) {
    ctx.signal.throwIfAborted();
    await forgetExpiredSecrets(id, now);
    deliveries += await deleteInBatches(
      deleteOldDeliveries(id, cutoff),
      batches,
    );
    events += await deleteInBatches(deleteOldEvents(id, cutoff), batches);
  }
  ctx.log.info("webhook log pruned", { deliveries, events });
}
