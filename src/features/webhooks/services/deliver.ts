import "server-only";

import { newId } from "@/shared/lib/ids";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { safeFetch } from "@/shared/lib/outbound";
import { retryDelayMs } from "@/shared/lib/outbound/retry";
import { prisma } from "@/shared/lib/prisma";
import {
  claimAttempt,
  type ClaimedAttempt,
  type ClaimIo,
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

export interface DeliverIo extends Partial<ClaimIo> {
  fetch?: typeof safeFetch;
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
  countsForEndpoint: boolean;
}

const RELEASED = { claimToken: null, claimedUntil: null };

async function isStillAddressed(
  tx: WebhookTransaction,
  { endpointId: id, organizationId, url }: ClaimedAttempt,
): Promise<boolean> {
  const endpoint = await tx.webhookEndpoint.findFirst({
    where: { id, organizationId },
    select: { url: true },
  });
  return endpoint?.url === url;
}

// WHY: an unreadable secret is not the receiver's fault, and the answer of an address that was
// replaced during the call says nothing about the new one.
async function countsForEndpoint(
  tx: WebhookTransaction,
  claimed: ClaimedAttempt,
  { error }: AttemptResult,
): Promise<boolean> {
  return error !== "secret-unreadable" && isStillAddressed(tx, claimed);
}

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
  const reason = settlement.countsForEndpoint
    ? await countFailure(settlement)
    : null;
  if (reason !== null) {
    const report = await disableLockedEndpoint(tx, claimed, {
      reason,
      error: result.error,
      now: result.finishedAt,
    });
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
  if (settlement.countsForEndpoint) {
    await countSuccess(settlement);
  }
  return { outcome: "succeeded" };
}

function delayAfter(
  { attempt }: ClaimedAttempt,
  { error, isGone, retryAfterSeconds }: AttemptResult,
  countsForEndpoint: boolean,
  random: () => number,
): number | null {
  const endsNow = error === null || (isGone && countsForEndpoint);
  return endsNow ? null : retryDelayMs({ attempt, retryAfterSeconds, random });
}

async function saveAttempt(
  claimed: ClaimedAttempt,
  result: AttemptResult,
  ctx: OrganizationJobContext,
  random: () => number,
): Promise<Settled> {
  return prisma.$transaction(async (tx) => {
    await lockEndpoint(tx, claimed);
    const counts = await countsForEndpoint(tx, claimed, result);
    const delayMs = delayAfter(claimed, result, counts, random);
    return settle(
      { tx, claimed, result, delayMs, countsForEndpoint: counts },
      ctx,
    );
  });
}

async function runDelivery(
  payload: DeliverPayload,
  ctx: OrganizationJobContext,
  io: Required<DeliverIo>,
): Promise<DeliveryOutcome> {
  const claimed = await claimAttempt(payload, ctx, io);
  if (typeof claimed === "string") {
    return claimed;
  }
  const result = await sendAttempt(claimed, ctx, io);
  if (ctx.signal.aborted) {
    return "stale";
  }
  const { outcome, report } = await saveAttempt(
    claimed,
    result,
    ctx,
    io.random,
  );
  if (outcome === "stale") {
    ctx.log.warn("webhook result discarded: claim lost", { ...payload });
  }
  await report?.();
  return outcome;
}

export async function deliverWebhook(
  payload: DeliverPayload,
  ctx: OrganizationJobContext,
  io: DeliverIo = {},
): Promise<DeliveryOutcome> {
  const outcome = await runDelivery(payload, ctx, {
    fetch: io.fetch ?? safeFetch,
    now: io.now ?? (() => new Date()),
    random: io.random ?? Math.random,
    newId: io.newId ?? newId,
  });
  const { deliveryId, attempt } = payload;
  ctx.log.info("webhook delivery finished", { deliveryId, attempt, outcome });
  return outcome;
}
