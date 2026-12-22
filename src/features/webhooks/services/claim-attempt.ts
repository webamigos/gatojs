import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { withJitter } from "@/shared/lib/outbound/retry";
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
const DEFER_STEP_MS = 5_000;
const MAX_DEFER_MS = 300_000;
const BACKLOG_HORIZON_MS = 300_000;
const MAX_COUNTED_BACKLOG =
  (MAX_DEFER_MS / DEFER_STEP_MS) * MAX_CONCURRENT_SENDS_PER_ORGANIZATION;

export interface ClaimedAttempt extends DeliverPayload {
  organizationId: string;
  endpointId: string;
  claimToken: string;
  url: string;
  secrets: SealedEndpointSecrets;
  message: WebhookMessage;
}

export interface ClaimIo {
  now: () => Date;
  random: () => number;
  newId: () => string;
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
  tx: Pick<WebhookTransaction, "webhookDelivery">,
  organizationId: string,
  now: Date,
): Promise<boolean> {
  const liveLeases = await tx.webhookDelivery.count({
    where: { organizationId, claimedUntil: { gte: now } },
    take: MAX_CONCURRENT_SENDS_PER_ORGANIZATION,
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
  return tx.webhookEndpoint.findFirst({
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

function countWaiting({
  tx,
  organizationId,
  now,
}: OpenAttempt): Promise<number> {
  const horizon = new Date(now.getTime() + BACKLOG_HORIZON_MS);
  return tx.webhookDelivery.count({
    where: {
      ...claimableAt(now),
      organizationId,
      nextAttemptAt: { lte: horizon },
    },
    take: MAX_COUNTED_BACKLOG,
  });
}

// WHY: a fixed delay would make every waiting delivery of a long backlog write a job every 5 s.
async function deferDelayMs(
  open: OpenAttempt,
  random: () => number,
): Promise<number> {
  const turns = Math.ceil(
    (await countWaiting(open)) / MAX_CONCURRENT_SENDS_PER_ORGANIZATION,
  );
  return withJitter(Math.min(DEFER_STEP_MS * turns, MAX_DEFER_MS), random);
}

async function defer(
  open: OpenAttempt,
  ctx: OrganizationJobContext,
  random: () => number,
): Promise<UnsentOutcome> {
  const delayMs = await deferDelayMs(open, random);
  const nextAttemptAt = new Date(open.now.getTime() + delayMs);
  if (!(await changeIfClaimable(open, { nextAttemptAt }))) {
    return "stale";
  }
  await enqueueAttempt(ctx.enqueue, open.payload, {
    tx: open.tx,
    delayMs,
    jobKey: `${attemptKey(open.payload)}:deferred:${nextAttemptAt.getTime()}`,
  });
  return "deferred";
}

type SendableAttempt = Omit<ClaimedAttempt, "claimToken">;

async function prepareAttempt(
  open: OpenAttempt,
): Promise<SendableAttempt | UnsentOutcome> {
  const { tx, payload, organizationId } = open;
  const delivery = await findDelivery(open);
  if (delivery === null) {
    return "stale";
  }
  const { endpointId } = delivery;
  const endpoint = await findEndpoint(open, endpointId);
  if (endpoint === null) {
    return "stale";
  }
  const { enabled, url, ...secrets } = endpoint;
  if (!enabled) {
    return cancel(open);
  }
  const source = { ...delivery, id: payload.deliveryId, organizationId };
  const message = await messageOf(tx, source);
  if (message.data === null) {
    return failAsTooLarge(open);
  }
  return { ...payload, organizationId, endpointId, url, secrets, message };
}

async function claim(
  open: OpenAttempt,
  attempt: SendableAttempt,
  io: ClaimIo,
): Promise<ClaimedAttempt | UnsentOutcome> {
  const claimToken = io.newId();
  const claimedUntil = new Date(open.now.getTime() + LEASE_MS);
  const claimed = await changeIfClaimable(open, { claimToken, claimedUntil });
  return claimed ? { ...attempt, claimToken } : "stale";
}

async function deferOrRefuse(
  open: OpenAttempt,
  ctx: OrganizationJobContext,
  io: ClaimIo,
): Promise<UnsentOutcome> {
  const attempt = await prepareAttempt(open);
  return typeof attempt === "string" ? attempt : defer(open, ctx, io.random);
}

async function claimOrRefuse(
  open: OpenAttempt,
  ctx: OrganizationJobContext,
  io: ClaimIo,
): Promise<ClaimedAttempt | UnsentOutcome> {
  const attempt = await prepareAttempt(open);
  if (typeof attempt === "string") {
    return attempt;
  }
  return (await hasFreeSendSlot(open.tx, open.organizationId, open.now))
    ? claim(open, attempt, io)
    : defer(open, ctx, io.random);
}

export async function claimAttempt(
  payload: DeliverPayload,
  ctx: OrganizationJobContext,
  io: ClaimIo,
): Promise<ClaimedAttempt | UnsentOutcome> {
  const { organizationId } = ctx;
  // WHY: without this look first, a backlog of one organization waits for its lock in the job
  // slots that all organizations share. The look under the lock keeps the limit.
  if (!(await hasFreeSendSlot(prisma, organizationId, io.now()))) {
    return prisma.$transaction((tx) =>
      deferOrRefuse({ tx, payload, organizationId, now: io.now() }, ctx, io),
    );
  }
  return prisma.$transaction(async (tx) => {
    await lockForOrganization(tx, organizationId, SEND_LOCK);
    return claimOrRefuse(
      { tx, payload, organizationId, now: io.now() },
      ctx,
      io,
    );
  });
}
