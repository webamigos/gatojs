import type { JobEnqueueOptions } from "@/shared/lib/jobs/define-jobs";
import type { EnqueueJob } from "@/shared/lib/jobs/enqueue";
import { JobPayloadError, type JobOrigin } from "@/shared/lib/jobs/runtime";

export const SUBSCRIBER_JOB = "queue.record";

export interface QueuedJob {
  origin: JobOrigin;
  organizationId: string | null;
  name: string;
  payload: unknown;
  options: JobEnqueueOptions;
}

export const queueProbe = {
  enqueued: [] as QueuedJob[],
  failure: null as Error | null,
  subscriberFailure: null as Error | null,
  refusedRecipients: [] as string[],
  reset(): void {
    queueProbe.enqueued.length = 0;
    queueProbe.failure = null;
    queueProbe.subscriberFailure = null;
    queueProbe.refusedRecipients.length = 0;
  },
};

interface DeliveryCounter {
  webhookDelivery: {
    count(args: {
      where: { organizationId: string };
      take: number;
    }): Promise<number>;
  };
}

async function assertUsableTransaction(
  tx: unknown,
  organizationId: string,
): Promise<void> {
  await (tx as DeliveryCounter).webhookDelivery.count({
    where: { organizationId },
    take: 1,
  });
}

export const recordEnqueue: EnqueueJob = async (
  origin,
  name,
  payload,
  options = {},
) => {
  const { organizationId } = origin;
  if (organizationId === null) {
    throw new JobPayloadError(
      `${name} is an organization job and needs an organization origin`,
      "scope-mismatch",
    );
  }
  if (options.tx !== undefined) {
    await assertUsableTransaction(options.tx, organizationId);
  }
  const failure =
    name === SUBSCRIBER_JOB ? queueProbe.subscriberFailure : queueProbe.failure;
  if (failure !== null) {
    throw failure;
  }
  const { to } = payload as { to?: string };
  if (to !== undefined && queueProbe.refusedRecipients.includes(to)) {
    throw new Error("mail refused");
  }
  const duplicate = queueProbe.enqueued.some(
    (job) => job.name === name && job.options.jobKey === options.jobKey,
  );
  queueProbe.enqueued.push({ origin, organizationId, name, payload, options });
  return { outboxId: `outbox-${queueProbe.enqueued.length}`, duplicate };
};
