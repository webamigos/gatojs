import type { JobEnqueueOptions } from "@/shared/lib/jobs";

export const DELIVER_JOB = "webhooks.deliver";

export interface DeliverPayload {
  deliveryId: string;
  attempt: number;
}

export function claimableAt(now: Date) {
  return {
    status: "pending",
    OR: [{ claimedUntil: null }, { claimedUntil: { lt: now } }],
  };
}

export function attemptKey({ deliveryId, attempt }: DeliverPayload): string {
  return `${deliveryId}:${attempt}`;
}

type Enqueue = (
  name: string,
  payload: unknown,
  options: JobEnqueueOptions,
) => Promise<unknown>;

export async function enqueueAttempt(
  enqueue: Enqueue,
  payload: DeliverPayload,
  options: { tx: unknown; delayMs?: number; jobKey?: string },
): Promise<void> {
  await enqueue(DELIVER_JOB, payload, {
    jobKey: attemptKey(payload),
    ...options,
  });
}
