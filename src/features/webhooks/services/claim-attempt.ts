import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import {
  attemptKey,
  claimableAt,
  enqueueAttempt,
  type DeliverPayload,
} from "./delivery-job";
import type { SealedEndpointSecrets } from "./endpoint-secret";
import {
  TEST_MESSAGE_DATA,
  TEST_MESSAGE_TYPE,
  type WebhookMessage,
} from "./message";
import type { WebhookTransaction } from "./transaction";

const MAX_CONCURRENT_SENDS_PER_ORGANIZATION = 5;
const SEND_LOCK = "webhooks.send";
const LEASE_MS = 60_000;
const DEFER_MS = 5_000;

export interface ClaimedAttempt extends DeliverPayload {
  organizationId: string;
  endpointId: string;
  claimToken: string;
  url: string;
  secrets: SealedEndpointSecrets;
  message: WebhookMessage;
}

export type UnsentOutcome = "stale" | "canceled" | "failed" | "deferred";

interface DeliverySource {
  id: string;
  organizationId: string;
  eventId: string | null;
  createdAt: Date;
}

async function messageOf(
  tx: WebhookTransaction,
  { id, organizationId, eventId, createdAt }: DeliverySource,
): Promise<WebhookMessage> {
  if (eventId === null) {
    return {
      id,
      organizationId,
      type: TEST_MESSAGE_TYPE,
      occurredAt: createdAt.toISOString(),
      data: TEST_MESSAGE_DATA,
    };
  }
  const event = await tx.webhookEvent.findFirstOrThrow({
    where: { id: eventId, organizationId },
    select: { id: true, type: true, occurredAt: true, data: true },
  });
  return {
    ...event,
    organizationId,
    occurredAt: event.occurredAt.toISOString(),
  };
}

async function hasFreeSendSlot(
  tx: WebhookTransaction,
  organizationId: string,
  now: Date,
): Promise<boolean> {
  const liveLeases = await tx.webhookDelivery.count({
    where: { organizationId, claimedUntil: { gte: now } },
  });
  return liveLeases < MAX_CONCURRENT_SENDS_PER_ORGANIZATION;
}

interface OpenAttempt {
  tx: WebhookTransaction;
  payload: DeliverPayload;
  organizationId: string;
  now: Date;
}

function stillClaimable({ payload, organizationId, now }: OpenAttempt) {
  return {
    ...claimableAt(now),
    id: payload.deliveryId,
    organizationId,
    attempts: payload.attempt - 1,
  };
}

// WHY: another writer can commit after the reads, so every change repeats the whole condition.
async function changeIfClaimable(
  open: OpenAttempt,
  data: Prisma.WebhookDeliveryUpdateManyMutationInput,
): Promise<boolean> {
  const { count } = await open.tx.webhookDelivery.updateMany({
    where: stillClaimable(open),
    data,
  });
  return count > 0;
}

function findDelivery(open: OpenAttempt) {
  return open.tx.webhookDelivery.findFirst({
    where: stillClaimable(open),
    select: { endpointId: true, eventId: true, createdAt: true },
  });
}

function findEndpoint({ tx, organizationId }: OpenAttempt, endpointId: string) {
  return tx.webhookEndpoint.findFirstOrThrow({
    where: { id: endpointId, organizationId },
    select: {
      enabled: true,
      url: true,
      organizationId: true,
      secretCiphertext: true,
      previousSecretCiphertext: true,
      previousSecretExpiresAt: true,
    },
  });
}

async function cancel(open: OpenAttempt): Promise<UnsentOutcome> {
  const canceled = await changeIfClaimable(open, { status: "canceled" });
  return canceled ? "canceled" : "stale";
}

async function failAsTooLarge(open: OpenAttempt): Promise<UnsentOutcome> {
  const failed = await changeIfClaimable(open, {
    status: "failed",
    attempts: open.payload.attempt,
    nextAttemptAt: null,
    lastError: "payload-too-large",
  });
  return failed ? "failed" : "stale";
}

async function defer(
  open: OpenAttempt,
  ctx: OrganizationJobContext,
): Promise<UnsentOutcome> {
  const nextAttemptAt = new Date(open.now.getTime() + DEFER_MS);
  if (!(await changeIfClaimable(open, { nextAttemptAt }))) {
    return "stale";
  }
  await enqueueAttempt(ctx.enqueue, open.payload, {
    tx: open.tx,
    delayMs: DEFER_MS,
    jobKey: `${attemptKey(open.payload)}:deferred:${nextAttemptAt.getTime()}`,
  });
  return "deferred";
}

async function claimOrRefuse(
  open: OpenAttempt,
  ctx: OrganizationJobContext,
  createToken: () => string,
): Promise<ClaimedAttempt | UnsentOutcome> {
  const { tx, payload, organizationId, now } = open;
  const delivery = await findDelivery(open);
  if (delivery === null) {
    return "stale";
  }
  const { endpointId } = delivery;
  const { enabled, url, ...secrets } = await findEndpoint(open, endpointId);
  if (!enabled) {
    return cancel(open);
  }
  const source = { ...delivery, id: payload.deliveryId, organizationId };
  const message = await messageOf(tx, source);
  if (message.data === null) {
    return failAsTooLarge(open);
  }
  if (!(await hasFreeSendSlot(tx, organizationId, now))) {
    return defer(open, ctx);
  }
  const claimToken = createToken();
  const claimedUntil = new Date(now.getTime() + LEASE_MS);
  const claimed = await changeIfClaimable(open, { claimToken, claimedUntil });
  return claimed
    ? {
        ...payload,
        organizationId,
        endpointId,
        claimToken,
        url,
        secrets,
        message,
      }
    : "stale";
}

export async function claimAttempt(
  payload: DeliverPayload,
  ctx: OrganizationJobContext,
  io: { now: () => Date; newId: () => string },
): Promise<ClaimedAttempt | UnsentOutcome> {
  const { organizationId } = ctx;
  return prisma.$transaction(async (tx) => {
    await lockForOrganization(tx, organizationId, SEND_LOCK);
    return claimOrRefuse(
      { tx, payload, organizationId, now: io.now() },
      ctx,
      io.newId,
    );
  });
}
