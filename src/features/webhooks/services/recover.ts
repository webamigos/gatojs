import "server-only";

import type { SystemJobContext } from "@/shared/lib/jobs";
import { enqueueJob } from "@/shared/lib/jobs/enqueue-job";
import { prisma } from "@/shared/lib/prisma";
import { attemptKey, claimableAt, enqueueAttempt } from "./delivery-job";

const MAX_REQUEUED_PER_ORGANIZATION = 500;

interface StalledDelivery {
  id: string;
  attempts: number;
  nextAttemptAt: Date | null;
}

function stalledSince(dueBefore: Date, now: Date) {
  return { ...claimableAt(now), nextAttemptAt: { lt: dueBefore } };
}

async function requeue(
  organizationId: string,
  { id, attempts, nextAttemptAt }: StalledDelivery,
  now: Date,
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const moved = await tx.webhookDelivery.updateMany({
      where: {
        ...claimableAt(now),
        id,
        organizationId,
        attempts,
        nextAttemptAt,
      },
      data: { nextAttemptAt: now },
    });
    if (moved.count === 0) {
      return false;
    }
    const payload = { deliveryId: id, attempt: attempts + 1 };
    const origin = { organizationId, actorUserId: null, serviceMode: false };
    await enqueueAttempt(
      (name, job, options) => enqueueJob(origin, name, job, options),
      payload,
      {
        tx,
        jobKey: `${attemptKey(payload)}:recovered:${nextAttemptAt?.getTime()}`,
      },
    );
    return true;
  });
}

async function recoverOrganization(
  organizationId: string,
  dueBefore: Date,
  now: Date,
  ctx: SystemJobContext,
): Promise<number> {
  const stalled = await prisma.webhookDelivery.findMany({
    where: { organizationId, ...stalledSince(dueBefore, now) },
    select: { id: true, attempts: true, nextAttemptAt: true },
    orderBy: { nextAttemptAt: "asc" },
    take: MAX_REQUEUED_PER_ORGANIZATION,
  });
  let requeued = 0;
  for (const delivery of stalled) {
    ctx.signal.throwIfAborted();
    requeued += (await requeue(organizationId, delivery, now)) ? 1 : 0;
  }
  return requeued;
}

export async function recoverStalledDeliveries(
  { stalledForMs }: { stalledForMs: number },
  ctx: SystemJobContext,
): Promise<{ requeued: number }> {
  const now = new Date();
  const dueBefore = new Date(now.getTime() - stalledForMs);
  const organizations = await prisma.organization.findMany({
    where: { webhookDeliveries: { some: stalledSince(dueBefore, now) } },
    select: { id: true },
  });
  let requeued = 0;
  for (const { id } of organizations) {
    requeued += await recoverOrganization(id, dueBefore, now, ctx);
  }
  ctx.log.info("stalled webhook deliveries requeued", {
    requeued,
    organizations: organizations.length,
  });
  return { requeued };
}
