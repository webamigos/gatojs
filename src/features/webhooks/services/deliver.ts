import "server-only";

import { newId } from "@/shared/lib/ids";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { safeFetch } from "@/shared/lib/outbound";
import { retryDelayMs } from "@/shared/lib/outbound/retry";
import { prisma } from "@/shared/lib/prisma";
import {
  claimAttempt,
  type ClaimedAttempt,
  type UnsentOutcome,
} from "./claim-attempt";
import { enqueueAttempt, type DeliverPayload } from "./delivery-job";
import {
  disableLockedEndpoint,
  lockEndpoint,
  shouldAutoDisable,
  type DisableReason,
} from "./endpoint-health";
import { sendAttempt, type AttemptResult } from "./send-attempt";
import type { WebhookTransaction } from "./transaction";

export type DeliveryOutcome =
  UnsentOutcome | "succeeded" | "retry-scheduled" | "endpoint-disabled";

export interface DeliverIo {
  fetch?: typeof safeFetch;
  now?: () => Date;
  random?: () => number;
  newId?: () => string;
}

interface Settled {
  outcome: DeliveryOutcome;
  report?: () => Promise<void>;
}

interface Settlement {
  tx: WebhookTransaction;
  claimed: ClaimedAttempt;
  result: AttemptResult;
  delayMs: number | null;
}

const RELEASED = { claimToken: null, claimedUntil: null };

function deliveryStatus({ result, delayMs }: Settlement): string {
  if (result.error === null) {
    return "succeeded";
  }
  return delayMs === null ? "failed" : "pending";
}

function nextAttemptAt({ result, delayMs }: Settlement): Date | null {
  return delayMs === null
    ? null
    : new Date(result.finishedAt.getTime() + delayMs);
}

async function saveResult(settlement: Settlement): Promise<boolean> {
  const { tx, claimed, result } = settlement;
  const { count } = await tx.webhookDelivery.updateMany({
    where: {
      id: claimed.deliveryId,
      organizationId: claimed.organizationId,
      claimToken: claimed.claimToken,
      status: "pending",
    },
    data: {
      ...RELEASED,
      attempts: claimed.attempt,
      status: deliveryStatus(settlement),
      nextAttemptAt: nextAttemptAt(settlement),
      lastStatusCode: result.statusCode,
      lastError: result.error,
    },
  });
  return count > 0;
}

async function releaseCanceled({ tx, claimed }: Settlement): Promise<boolean> {
  const { count } = await tx.webhookDelivery.updateMany({
    where: {
      id: claimed.deliveryId,
      organizationId: claimed.organizationId,
      claimToken: claimed.claimToken,
      status: "canceled",
    },
    data: RELEASED,
  });
  return count > 0;
}

async function logAttempt({ tx, claimed, result }: Settlement): Promise<void> {
  await tx.webhookAttempt.create({
    data: {
      organizationId: claimed.organizationId,
      deliveryId: claimed.deliveryId,
      number: claimed.attempt,
      startedAt: result.startedAt,
      durationMs: result.durationMs,
      statusCode: result.statusCode,
      error: result.error,
      responseSnippet: result.responseSnippet,
    },
  });
}

async function countSuccess({
  tx,
  claimed,
  result,
}: Settlement): Promise<void> {
  await tx.webhookEndpoint.updateMany({
    where: { id: claimed.endpointId, organizationId: claimed.organizationId },
    data: {
      consecutiveFailures: 0,
      firstFailureAt: null,
      lastSuccessAt: result.finishedAt,
    },
  });
}

async function countFailure({
  tx,
  claimed,
  result,
}: Settlement): Promise<DisableReason | null> {
  const { endpointId: id, organizationId } = claimed;
  await tx.webhookEndpoint.updateMany({
    where: { id, organizationId, firstFailureAt: null },
    data: { firstFailureAt: result.finishedAt },
  });
  const endpoints = await tx.webhookEndpoint.updateManyAndReturn({
    where: { id, organizationId },
    data: { consecutiveFailures: { increment: 1 } },
    select: {
      consecutiveFailures: true,
      lastSuccessAt: true,
      firstFailureAt: true,
      createdAt: true,
    },
  });
  if (result.isGone) {
    return "gone";
  }
  return endpoints.some((endpoint) =>
    shouldAutoDisable(endpoint, result.finishedAt),
  )
    ? "failures"
    : null;
}

async function settleFailure(
  settlement: Settlement,
  ctx: OrganizationJobContext,
): Promise<Settled> {
  const { tx, claimed, result, delayMs } = settlement;
  const reason = await countFailure(settlement);
  if (reason !== null) {
    const report = await disableLockedEndpoint(
      tx,
      claimed,
      reason,
      result.finishedAt,
    );
    return { outcome: "endpoint-disabled", report: report ?? undefined };
  }
  if (delayMs === null) {
    return { outcome: "failed" };
  }
  await enqueueAttempt(
    ctx.enqueue,
    { deliveryId: claimed.deliveryId, attempt: claimed.attempt + 1 },
    { tx, delayMs },
  );
  return { outcome: "retry-scheduled" };
}

async function settle(
  settlement: Settlement,
  ctx: OrganizationJobContext,
): Promise<Settled> {
  if (!(await saveResult(settlement))) {
    if (!(await releaseCanceled(settlement))) {
      return { outcome: "stale" };
    }
    await logAttempt(settlement);
    return { outcome: "canceled" };
  }
  await logAttempt(settlement);
  if (settlement.result.error !== null) {
    return settleFailure(settlement, ctx);
  }
  await countSuccess(settlement);
  return { outcome: "succeeded" };
}

function delayAfter(
  { attempt }: ClaimedAttempt,
  { error, isGone, retryAfterSeconds }: AttemptResult,
  random: () => number,
): number | null {
  return error === null || isGone
    ? null
    : retryDelayMs({ attempt, retryAfterSeconds, random });
}

export async function deliverWebhook(
  payload: DeliverPayload,
  ctx: OrganizationJobContext,
  io: DeliverIo = {},
): Promise<DeliveryOutcome> {
  const now = io.now ?? (() => new Date());
  const claimed = await claimAttempt(payload, ctx, {
    now,
    newId: io.newId ?? newId,
  });
  if (typeof claimed === "string") {
    return claimed;
  }
  const result = await sendAttempt(claimed, ctx.signal, {
    now,
    fetch: io.fetch ?? safeFetch,
  });
  if (ctx.signal.aborted) {
    return "stale";
  }
  const delayMs = delayAfter(claimed, result, io.random ?? Math.random);
  const { outcome, report } = await prisma.$transaction(async (tx) => {
    await lockEndpoint(tx, claimed);
    return settle({ tx, claimed, result, delayMs }, ctx);
  });
  if (outcome === "stale") {
    ctx.log.warn("webhook result discarded: claim lost", { ...payload });
  }
  await report?.();
  return outcome;
}
