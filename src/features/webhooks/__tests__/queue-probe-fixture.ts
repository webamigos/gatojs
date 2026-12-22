import type { JobEnqueueOptions } from "@/shared/lib/jobs/define-jobs";
import type { EnqueueJob } from "@/shared/lib/jobs/enqueue";
import { JobPayloadError } from "@/shared/lib/jobs/runtime";

export interface QueuedJob {
  organizationId: string | null;
  name: string;
  payload: unknown;
  options: JobEnqueueOptions;
}

export const queueProbe = {
  enqueued: [] as QueuedJob[],
  failure: null as Error | null,
  reset(): void {
    queueProbe.enqueued.length = 0;
    queueProbe.failure = null;
  },
};

interface DeliveryCounter {
  webhookDelivery: {
    count(args: { where: { organizationId: string } }): Promise<number>;
  };
}

async function assertUsableTransaction(
  tx: unknown,
  organizationId: string,
): Promise<void> {
  await (tx as DeliveryCounter).webhookDelivery.count({
    where: { organizationId },
  });
}

export const recordEnqueue: EnqueueJob = async (
  { organizationId },
  name,
  payload,
  options = {},
) => {
  if (organizationId === null) {
    throw new JobPayloadError(
      `${name} is an organization job and needs an organization origin`,
      "scope-mismatch",
    );
  }
  if (options.tx !== undefined) {
    await assertUsableTransaction(options.tx, organizationId);
  }
  if (queueProbe.failure !== null) {
    throw queueProbe.failure;
  }
  const duplicate = queueProbe.enqueued.some(
    (job) => job.name === name && job.options.jobKey === options.jobKey,
  );
  queueProbe.enqueued.push({ organizationId, name, payload, options });
  return { outboxId: `outbox-${queueProbe.enqueued.length}`, duplicate };
};
